"""
Migra o Cemag Academy antigo (outro servidor Postgres, schema SCHEMA_DB_NAME) para este.

    python manage.py migrar_academy_antigo --simular   # roda tudo e desfaz no final (relatório)
    python manage.py migrar_academy_antigo             # grava

O banco antigo é aberto SOMENTE LEITURA (variáveis *_BACKUP do .env). Os arquivos
(PDFs, vídeos, livro) já estão no mesmo bucket S3 — só os caminhos são copiados.
Cada registro migrado fica em legado.MigracaoLegado, então rodar de novo traz só o
que ainda não foi migrado (carga final no dia da virada). Nada que já existe aqui é
alterado: usuários atuais (mesma matrícula) só são ligados ao histórico antigo.

Mapeamento
  users_customuser + cadastros_funcionario → User (pela matrícula; senha mantida;
      funcionário sem login → usuário sem senha; LEI→colaborador, LID→gestor, ADM/DIR→rh)
  cadastros_setor → Department (por nome)          materiais_pasta → Course (trilha)
  materiais_material → Module "Materiais" + Lesson pasta_funcionarios/setores → público-alvo
  avaliacoes_prova/questao/alternativa → Assessment/Question/QuestionOption (nota mínima mantida)
  provarealizada + resposta + visualizacao → CourseProgress
  materiais_certificado → Certificate (mesmo UUID)  avaliacaoeficacia → AvaliacaoEficacia
  biblioteca_livro → LibraryItem
"""
import re
import unicodedata
import uuid
from collections import defaultdict

import psycopg2
import psycopg2.extras
from decouple import config
from django.contrib.auth.hashers import make_password
from django.core.files.storage import default_storage
from django.core.management.base import BaseCommand
from django.db import transaction

from apps.accounts.models import Department, Permission, User
from apps.certificates.models import Certificate
from apps.courses.models import Assessment, Course, Lesson, Module, Question, QuestionOption
from apps.eficacia.models import AvaliacaoEficacia
from apps.legado.models import MigracaoLegado
from apps.library.models import LibraryItem
from apps.progress.models import CourseProgress

PERFIS = {'LEI': 'colaborador', 'LID': 'gestor', 'ADM': 'rh', 'DIR': 'rh'}
# Setores antigos com nome diferente do cadastro atual
SETORES_ALIAS = {
    'CORTE/ESTAMP.': 'CORTE/ ESTAMPARIA',
    'FORJARIA/TRAT. TERMI': 'FORJARIA',
    'TI - MANUNTECAO - REDE': 'T.I - MANUNTENÇÃO -  REDE',
}
RE_DRIVE = re.compile(r'/(?:folders|d)/([A-Za-z0-9_-]{10,})|[?&]id=([A-Za-z0-9_-]{10,})')


class Simulacao(Exception):
    pass


def _chave(s):
    s = unicodedata.normalize('NFD', s or '').encode('ascii', 'ignore').decode().upper()
    return re.sub(r'[^A-Z0-9]', '', s)


def _drive_id(valor):
    valor = (valor or '').strip()
    m = RE_DRIVE.search(valor)
    if m:
        return m.group(1) or m.group(2)
    return valor if re.fullmatch(r'[A-Za-z0-9_-]{20,}', valor) else ''


class Mapa:
    """id antigo → id novo, carregado de MigracaoLegado e gravado em lote."""

    def __init__(self):
        self.m = defaultdict(dict)
        for t, a, n in MigracaoLegado.objects.values_list('tabela_antiga', 'id_antigo', 'id_novo'):
            self.m[t][a] = n
        self.novos = []

    def get(self, tabela, id_antigo):
        return self.m[tabela].get(str(id_antigo))

    def add(self, tabela, id_antigo, obj):
        self.m[tabela][str(id_antigo)] = str(obj.pk)
        self.novos.append(MigracaoLegado(tabela_antiga=tabela, id_antigo=str(id_antigo),
                                         modelo_novo=obj._meta.label, id_novo=str(obj.pk)))

    def gravar(self):
        MigracaoLegado.objects.bulk_create(self.novos, batch_size=500)
        self.novos = []


class Command(BaseCommand):
    help = 'Migra o Cemag Academy antigo para este banco (use --simular antes).'

    def add_arguments(self, parser):
        parser.add_argument('--simular', action='store_true', help='Roda tudo e desfaz no final.')
        parser.add_argument('--sem-drive', action='store_true',
                            help='Não sincroniza as pastas do Drive das trilhas.')

    # ── leitura do banco antigo ──────────────────────────────────────────────
    def _ler(self):
        schema = config('SCHEMA_DB_NAME', default='cemag_academy')
        cn = psycopg2.connect(
            host=config('DB_HOST_BACKUP'), port=config('DB_PORT_BACKUP', default='5432'),
            dbname=config('DB_NAME_BACKUP'), user=config('DB_USER_BACKUP'),
            password=config('DB_PASSWORD_BACKUP'), connect_timeout=20,
        )
        cn.set_session(readonly=True)
        cu = cn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
        tabelas = [
            'users_customuser', 'cadastros_funcionario', 'cadastros_setor', 'materiais_pasta',
            'materiais_material', 'materiais_pasta_funcionarios', 'materiais_pasta_setores',
            'materiais_visualizacao', 'materiais_certificado', 'materiais_avaliacaoeficacia',
            'materiais_respostaavaliacaoeficacia', 'avaliacoes_prova', 'avaliacoes_questao',
            'avaliacoes_alternativa', 'avaliacoes_provarealizada', 'avaliacoes_resposta',
            'biblioteca_livro',
        ]
        dados = {}
        for t in tabelas:
            cu.execute(f'select * from "{schema}"."{t}" order by id')
            dados[t] = cu.fetchall()
        cn.close()
        return dados

    # ── execução ─────────────────────────────────────────────────────────────
    def handle(self, *args, **opts):
        self.simular = opts['simular']
        self.rel = defaultdict(int)       # contagens
        self.avisos = defaultdict(list)   # inconsistências
        self.aulas_do_material = defaultdict(list)  # material antigo → aulas criadas
        self.total_aulas = defaultdict(int)
        self.novos_cursos = set()
        d = self._ler()
        self.stdout.write('Banco antigo lido: ' + ', '.join(f'{t}={len(v)}' for t, v in d.items()))

        try:
            with transaction.atomic():
                self.mapa = Mapa()
                self._usuarios(d)
                self._trilhas(d)
                self._provas(d)
                self._progresso(d)
                self._certificados(d)
                self._eficacia(d)
                self._biblioteca(d)
                self.mapa.gravar()
                if self.simular:
                    raise Simulacao()
        except Simulacao:
            self.stdout.write(self.style.WARNING('\nSIMULAÇÃO: nada foi gravado (transação desfeita).'))
        else:
            self.stdout.write(self.style.SUCCESS('\nMigração gravada.'))
            if not opts['sem_drive']:
                self._sincronizar_drive()

        self.stdout.write('\nResumo:')
        for k, v in self.rel.items():
            self.stdout.write(f'  {k}: {v}')
        for k, itens in self.avisos.items():
            self.stdout.write(self.style.WARNING(f'\n{k} ({len(itens)}):'))
            for i in itens[:40]:
                self.stdout.write(f'  - {i}')
            if len(itens) > 40:
                self.stdout.write(f'  … +{len(itens) - 40}')

    # ── usuários ─────────────────────────────────────────────────────────────
    def _usuarios(self, d):
        setores = {s['id']: s['nome'] for s in d['cadastros_setor']}
        deptos = {_chave(x.nome): x.nome for x in Department.objects.all()}

        def depto(setor_id):
            nome = setores.get(setor_id, '')
            if not nome:
                return ''
            achado = deptos.get(_chave(SETORES_ALIAS.get(nome, nome)))
            if not achado:
                self.avisos['setores sem equivalente (usuário fica sem setor)'].append(nome)
            return achado or ''

        logins = {u['id']: u for u in d['users_customuser']}
        pessoas = {}  # matrícula → dados
        for f in d['cadastros_funcionario']:
            u = logins.get(f['user_id'])
            mat = str(f['matricula']).strip()
            if u and str(u['matricula']) != mat:
                self.avisos['matrícula do login diferente da do funcionário (usada a do funcionário)'].append(
                    f"{f['nome']}: funcionário {mat} / login {u['matricula']}")
            pessoas[mat] = {'func': f, 'login': u, 'setor': depto(f['setor_id'])}
        ligados = {f['user_id'] for f in d['cadastros_funcionario'] if f['user_id']}
        for u in d['users_customuser']:
            if u['id'] in ligados:
                continue
            mat = str(u['matricula']).strip()
            if mat in pessoas:
                self.avisos['login sem funcionário com matrícula já usada (ligado ao mesmo usuário)'].append(mat)
                continue
            pessoas[mat] = {'func': None, 'login': u, 'setor': ''}

        atuais = {x.matricula: x for x in User.objects.all()}
        novos, perms = [], []
        for mat, p in pessoas.items():
            f, u = p['func'], p['login']
            existente = atuais.get(mat)
            if existente is None:
                if self._ja(p):
                    continue
                nome = (f['nome'] if f else f"{u['first_name']} {u['last_name']}").strip() or mat
                inativo = bool(f and f['excluido']) or bool(u and not u['is_active'])
                perm = Permission()
                perms.append(perm)
                existente = User(
                    id=uuid.uuid4(), matricula=mat, nome=nome, email='',
                    role=PERFIS.get((u or {}).get('type') or '', 'rh' if u and u['is_superuser'] else 'colaborador'),
                    status='inativo' if inativo else 'ativo', is_active=not inativo,
                    departamento=p['setor'],
                    password=u['password'] if u else make_password(None),  # sem login → sem senha
                )
                existente._perm = perm
                novos.append(existente)
                self.rel['usuários criados'] += 1
                if not u:
                    self.rel['  … sem senha (funcionário sem login no antigo)'] += 1
            else:
                self.rel['usuários já existentes (só ligados ao histórico)'] += 1
            if f and not self.mapa.get('cadastros_funcionario', f['id']):
                self.mapa.add('cadastros_funcionario', f['id'], existente)
            if u and not self.mapa.get('users_customuser', u['id']):
                self.mapa.add('users_customuser', u['id'], existente)

        Permission.objects.bulk_create(perms, batch_size=500)
        for x in novos:
            x.permissions_obj = x._perm
        User.objects.bulk_create(novos, batch_size=500)
        # Logins sem funcionário cuja matrícula já existe: liga ao mesmo usuário
        por_mat = {x.matricula: x for x in User.objects.all()}
        for u in d['users_customuser']:
            if not self.mapa.get('users_customuser', u['id']) and str(u['matricula']) in por_mat:
                self.mapa.add('users_customuser', u['id'], por_mat[str(u['matricula'])])

    def _ja(self, p):
        f, u = p['func'], p['login']
        return bool((f and self.mapa.get('cadastros_funcionario', f['id'])) or
                    (u and self.mapa.get('users_customuser', u['id'])))

    def _user(self, tabela, id_antigo):
        uid = self.mapa.get(tabela, id_antigo) if id_antigo else None
        return uuid.UUID(uid) if uid else None

    # ── trilhas, módulos e aulas ─────────────────────────────────────────────
    def _trilhas(self, d):
        setores = {s['id']: s['nome'] for s in d['cadastros_setor']}
        deptos = {_chave(x.nome): str(x.id) for x in Department.objects.all()}
        setores_da_pasta = defaultdict(list)
        for ps in d['materiais_pasta_setores']:
            nome = setores.get(ps['setor_id'], '')
            did = deptos.get(_chave(SETORES_ALIAS.get(nome, nome)))
            if did and did not in setores_da_pasta[ps['pasta_id']]:
                setores_da_pasta[ps['pasta_id']].append(did)

        cursos, datas = [], {}
        for p in d['materiais_pasta']:
            if self.mapa.get('materiais_pasta', p['id']):
                continue
            nome = p['nome'].strip()
            if p['is_norma_regulamentadora'] or re.match(r'^NR\b', nome, re.I):
                categoria = 'Normas Regulamentadoras'
            elif 'INSTRU' in _chave(nome):
                categoria = 'Instruções de Trabalho'
            elif 'DOCUMENT' in _chave(nome) or 'PROCEDIMENT' in _chave(nome):
                categoria = 'Documentos'
            else:
                categoria = 'Geral'
            c = Course(
                id=uuid.uuid4(), titulo=nome[:300], descricao=p['descricao'] or '',
                carga_horaria=int(p['carga_horaria'] or 0), publicado=True, categoria=categoria,
                criado_por_id=self._user('users_customuser', p['created_by_id']),
                departamentos_alvo=setores_da_pasta.get(p['id'], []),
                drive_folder_id=_drive_id(p['pasta_drive']) or None,
            )
            cursos.append(c)
            datas[c.id] = p['created_at']
            self.mapa.add('materiais_pasta', p['id'], c)
        Course.objects.bulk_create(cursos)
        for c in cursos:
            c.criado_em = datas[c.id]
        Course.objects.bulk_update(cursos, ['criado_em'])
        self.rel['trilhas criadas'] += len(cursos)
        self.novos_cursos = {c.id for c in cursos}

        # Público-alvo individual
        Through = Course.colaboradores_alvo.through
        pares = set()
        for pf in d['materiais_pasta_funcionarios']:
            cid = self.mapa.get('materiais_pasta', pf['pasta_id'])
            uid = self._user('cadastros_funcionario', pf['funcionario_id'])
            if cid and uid and uuid.UUID(cid) in self.novos_cursos:
                pares.add((uuid.UUID(cid), uid))
        Through.objects.bulk_create([Through(course_id=c, user_id=u) for c, u in pares],
                                    batch_size=1000, ignore_conflicts=True)
        self.rel['atribuições de trilha a colaboradores'] += len(pares)

        # Um módulo "Materiais" por trilha, uma aula por material
        por_pasta = defaultdict(list)
        for m in d['materiais_material']:
            por_pasta[m['pasta_id']].append(m)
        modulos, aulas = [], []
        for pasta_id, mats in por_pasta.items():
            cid = self.mapa.get('materiais_pasta', pasta_id)
            if not cid or uuid.UUID(cid) not in self.novos_cursos:
                continue
            mod = Module(id=uuid.uuid4(), curso_id=uuid.UUID(cid), titulo='Materiais', ordem=0)
            modulos.append(mod)
            ordem = 0
            for m in sorted(mats, key=lambda x: (x['created_at'], x['id'])):
                for tipo, conteudo, sufixo in self._conteudos(m):
                    a = Lesson(id=uuid.uuid4(), modulo=mod, titulo=(m['nome'].strip() + sufixo)[:300],
                               descricao=m['descricao'] or '', tipo=tipo, conteudo=conteudo, ordem=ordem)
                    ordem += 1
                    aulas.append(a)
                    self.aulas_do_material[m['id']].append(a.id)
                    self.rel[f'aulas criadas ({tipo})'] += 1
                if self.aulas_do_material.get(m['id']):
                    self.mapa.add('materiais_material', m['id'], Lesson(id=self.aulas_do_material[m['id']][0]))
        Module.objects.bulk_create(modulos)
        Lesson.objects.bulk_create(aulas, batch_size=500)
        self.rel['módulos criados'] += len(modulos)
        for a in aulas:
            self.total_aulas[a.modulo.curso_id] += 1

    def _conteudos(self, m):
        """[(tipo, conteudo, sufixo do título)] — um material pode virar mais de uma aula."""
        saida = []
        tem_varios = sum(bool(m[k]) for k in ('video', 'arquivo', 'video_youtube', 'arquivo_drive')) > 1
        if m['video']:
            saida.append(('video', default_storage.url(m['video']), ' (vídeo)' if tem_varios else ''))
        if m['video_youtube']:
            vid = m['video_youtube'].strip()
            mm = re.search(r'(?:v=|youtu\.be/|embed/)([A-Za-z0-9_-]{6,})', vid)
            vid = mm.group(1) if mm else vid
            saida.append(('video', f'https://www.youtube.com/embed/{vid}', ' (vídeo)' if tem_varios else ''))
        if m['arquivo']:
            ext = m['arquivo'].rsplit('.', 1)[-1].lower()
            tipo = {'pdf': 'pdf', 'png': 'imagem', 'jpg': 'imagem', 'jpeg': 'imagem',
                    'xls': 'excel', 'xlsx': 'excel'}.get(ext, 'pdf')
            saida.append((tipo, default_storage.url(m['arquivo']), ''))
        if m['arquivo_drive']:
            valor = m['arquivo_drive'].strip()
            if '/folders/' in valor:
                saida.append(('texto', f'Pasta no Google Drive: {valor}', ' (pasta do Drive)' if tem_varios else ''))
            else:
                saida.append(('drive', _drive_id(valor) or valor, ' (Drive)' if tem_varios else ''))
        if not saida:
            self.avisos['materiais sem conteúdo (não migrados)'].append(m['nome'])
        return saida

    # ── provas ───────────────────────────────────────────────────────────────
    def _provas(self, d):
        questoes_por_prova = defaultdict(list)
        for q in d['avaliacoes_questao']:
            questoes_por_prova[q['prova_id']].append(q)
        alternativas = defaultdict(list)
        for a in d['avaliacoes_alternativa']:
            alternativas[a['questao_id']].append(a)

        cursos = {str(c.id): c for c in Course.objects.filter(id__in=self.novos_cursos)}
        avals, qs, ops, cursos_alt = [], [], [], []
        self.prova_do_curso = {}
        for p in d['avaliacoes_prova']:
            if self.mapa.get('avaliacoes_prova', p['id']):
                continue
            cid = self.mapa.get('materiais_pasta', p['pasta_id'])
            curso = cursos.get(cid)
            if not curso:
                self.avisos['provas sem trilha migrada'].append(p['titulo'])
                continue
            if curso.avaliacao_id or curso.id in self.prova_do_curso.values():
                self.avisos['trilha com mais de uma prova (só a primeira foi ligada)'].append(p['titulo'])
                continue
            av = Assessment(id=uuid.uuid4(), titulo=p['titulo'][:300],
                            nota_minima_aprovacao=float(p['nota_minima'] or 0), tentativas_permitidas=3)
            avals.append(av)
            curso.avaliacao_id = av.id
            cursos_alt.append(curso)
            self.prova_do_curso[p['id']] = curso.id
            self.mapa.add('avaliacoes_prova', p['id'], av)
            lista = questoes_por_prova[p['id']]
            peso = round(10 / len(lista), 4) if lista else 1
            for i, q in enumerate(lista):
                qq = Question(id=uuid.uuid4(), avaliacao=av, texto=q['enunciado'],
                              tipo='multipla_escolha', peso=peso)
                qs.append(qq)
                self.mapa.add('avaliacoes_questao', q['id'], qq)
                for a in alternativas[q['id']]:
                    o = QuestionOption(id=uuid.uuid4(), questao=qq, texto=a['texto'][:500], correta=bool(a['correta']))
                    ops.append(o)
                    self.mapa.add('avaliacoes_alternativa', a['id'], o)
        Assessment.objects.bulk_create(avals)
        Question.objects.bulk_create(qs, batch_size=500)
        QuestionOption.objects.bulk_create(ops, batch_size=500)
        Course.objects.bulk_update(cursos_alt, ['avaliacao'])
        self.rel['provas criadas'] += len(avals)
        self.rel['questões criadas'] += len(qs)
        self.rel['alternativas criadas'] += len(ops)

    # ── progresso (visualizações + provas + certificados) ───────────────────
    def _progresso(self, d):
        prog = defaultdict(lambda: {'aulas': set(), 'datas': [], 'tentativas': 0, 'cert': None})

        def item(uid, cid):
            return prog[(uid, cid)] if uid and cid else None

        for v in d['materiais_visualizacao']:
            uid = self._user('cadastros_funcionario', v['funcionario_id'])
            cid = self.mapa.get('materiais_pasta', v['pasta_id'])
            it = item(uid, cid and uuid.UUID(cid))
            if it is None:
                continue
            it['aulas'].update(self.aulas_do_material.get(v['material_id'], []))
            it['datas'].append(v['visualizado_em'])

        prova_pasta = {p['id']: p['pasta_id'] for p in d['avaliacoes_prova']}
        nota_min = {p['id']: float(p['nota_minima'] or 0) for p in d['avaliacoes_prova']}
        for r in d['avaliacoes_provarealizada']:
            uid = self._user('users_customuser', r['usuario_id'])
            cid = self.mapa.get('materiais_pasta', prova_pasta.get(r['prova_id']))
            it = item(uid, cid and uuid.UUID(cid))
            if it is None:
                continue
            it['tentativas'] += 1
            it['prova'] = r['prova_id']
            it['datas'].append(r['data_realizacao'])

        # Nota: soma das questões acertadas (última resposta de cada questão), escala 0–10
        questao_prova = {q['id']: q['prova_id'] for q in d['avaliacoes_questao']}
        n_questoes = defaultdict(int)
        for q in d['avaliacoes_questao']:
            n_questoes[q['prova_id']] += 1
        ultima = {}
        for r in d['avaliacoes_resposta']:
            ultima[(r['funcionario_id'], r['questao_id'])] = r
        acertos = defaultdict(float)
        for (login, qid), r in ultima.items():
            acertos[(login, questao_prova.get(qid))] += float(r['nota'] or 0)
        logins_prova = {(r['usuario_id'], r['prova_id']) for r in d['avaliacoes_provarealizada']}

        for c in d['materiais_certificado']:
            uid = self._user('users_customuser', c['usuario_id'])
            cid = self.mapa.get('materiais_pasta', c['pasta_id'])
            it = item(uid, cid and uuid.UUID(cid))
            if it is not None:
                it['cert'] = c['data_emissao_certificado']

        login_do_user = {}
        for u in d['users_customuser']:
            uid = self._user('users_customuser', u['id'])
            if uid:
                login_do_user[uid] = u['id']

        novos = []
        for (uid, cid), it in prog.items():
            if cid not in self.novos_cursos:
                continue
            total = self.total_aulas.get(cid, 0)
            perc = (len(it['aulas']) / total * 100) if total else 0.0
            p = CourseProgress(colaborador_id=uid, curso_id=cid, aulas_completas=[str(a) for a in it['aulas']],
                               percentual=round(min(perc, 100.0), 2), tentativas_realizadas=it['tentativas'])
            prova = it.get('prova')
            if prova:
                login = login_do_user.get(uid)
                nq = n_questoes.get(prova, 0)
                nota = round(acertos.get((login, prova), 0) / nq * 10, 2) if nq else 0.0
                p.nota_avaliacao = nota
                aprovado = nota >= nota_min.get(prova, 0)
                p.status_avaliacao = 'aprovado' if aprovado else 'reprovado'
                if (login, prova) not in logins_prova:
                    self.avisos['respostas sem prova realizada'].append(f'{uid} / prova {prova}')
            datas = sorted(x for x in it['datas'] if x)
            p.data_inicio = (datas[0].date() if datas else (it['cert'].date() if it['cert'] else None))
            # Concluída só com certificado, prova aprovada, ou todo o material visto numa trilha SEM prova
            # (trilha com prova e material 100% visto fica "em andamento": falta a avaliação final)
            trilha_tem_prova = cid in set(self.prova_do_curso.values())
            if it['cert'] or p.status_avaliacao == 'aprovado' or (perc >= 100 and not trilha_tem_prova):
                p.status = 'concluido'
                p.percentual = 100.0
                fim = it['cert'] or (datas[-1] if datas else None)
                p.data_conclusao = fim.date() if fim else None
                p.certificado_gerado = bool(it['cert'])
            elif p.status_avaliacao == 'reprovado':
                p.status = 'reprovado'
            else:
                p.status = 'em_andamento' if (it['aulas'] or it['tentativas']) else 'nao_iniciado'
            if prova:
                p._legado = {'login': login_do_user.get(uid), 'prova': prova,
                             'quando': max((r['data_realizacao'] for r in d['avaliacoes_provarealizada']
                                            if r['prova_id'] == prova and r['usuario_id'] == login_do_user.get(uid)),
                                           default=None)}
            novos.append(p)
            self.rel[f'progressos criados ({p.status})'] += 1
        CourseProgress.objects.bulk_create(novos, batch_size=500)
        self._tentativas_legado(d, novos, ultima)

    def _tentativas_legado(self, d, progressos, ultima):
        """
        As respostas do antigo viram uma tentativa (origem "legado") por pessoa e prova.
        O antigo não ligava resposta a tentativa: fica a última resposta de cada questão.
        """
        from apps.progress.models import RespostaTentativa, TentativaAvaliacao
        questoes = defaultdict(list)
        for q in d['avaliacoes_questao']:
            questoes[q['prova_id']].append(q)
        alternativas = {a['id']: a for a in d['avaliacoes_alternativa']}
        pesos = {q.id: q.peso for q in Question.objects.filter(
            id__in=[uuid.UUID(v) for v in self.mapa.m['avaliacoes_questao'].values()])}
        tentativas, respostas = [], []
        for p in progressos:
            leg = getattr(p, '_legado', None)
            if not leg:
                continue
            t = TentativaAvaliacao(progresso=p, numero=max(p.tentativas_realizadas, 1),
                                   realizada_em=leg['quando'] or p.atualizado_em, nota=p.nota_avaliacao,
                                   aprovado=p.status_avaliacao == 'aprovado', origem=TentativaAvaliacao.ORIGEM_LEGADO)
            tentativas.append(t)
            for i, q in enumerate(questoes[leg['prova']]):
                qid = self.mapa.get('avaliacoes_questao', q['id'])
                r = ultima.get((leg['login'], q['id']))
                alt = alternativas.get(r['alternativa_selecionada_id']) if r else None
                oid = self.mapa.get('avaliacoes_alternativa', alt['id']) if alt else None
                peso = pesos.get(uuid.UUID(qid), 1) if qid else 1
                correta = bool(alt and alt['correta'])
                respostas.append(RespostaTentativa(
                    tentativa=t, questao_id=uuid.UUID(qid) if qid else None, questao_texto=q['enunciado'],
                    tipo='multipla_escolha', opcao_id=uuid.UUID(oid) if oid else None,
                    opcao_texto=(alt['texto'] if alt else '')[:500], correta=correta,
                    pontos=peso if correta else 0, peso=peso, ordem=i,
                ))
        TentativaAvaliacao.objects.bulk_create(tentativas, batch_size=500)
        RespostaTentativa.objects.bulk_create(respostas, batch_size=1000)
        self.rel['tentativas de prova (histórico do antigo)'] += len(tentativas)
        self.rel['  … respostas registradas'] += len(respostas)

    # ── certificados ─────────────────────────────────────────────────────────
    def _certificados(self, d):
        cursos = {c.id: c for c in Course.objects.filter(id__in=self.novos_cursos)}
        vistos, novos, datas = set(), [], {}
        for c in d['materiais_certificado']:
            if self.mapa.get('materiais_certificado', c['id']):
                continue
            uid = self._user('users_customuser', c['usuario_id'])
            cid = self.mapa.get('materiais_pasta', c['pasta_id'])
            curso = cursos.get(uuid.UUID(cid)) if cid else None
            if not uid or not curso:
                self.avisos['certificados sem usuário ou trilha'].append(str(c['identificador_finalizado']))
                continue
            if (uid, curso.id) in vistos:
                self.avisos['certificado repetido para a mesma pessoa e trilha (mantido o primeiro)'].append(
                    str(c['identificador_finalizado']))
                continue
            vistos.add((uid, curso.id))
            cert = Certificate(
                id=c['identificador_finalizado'] or uuid.uuid4(), colaborador_id=uid, curso=curso,
                titulo=curso.titulo, carga_horaria=curso.carga_horaria,
                data_conclusao=c['data_emissao_certificado'].date(),
                gestor_nome='Recursos Humanos', gestor_cargo='Recursos Humanos',
            )
            novos.append(cert)
            datas[cert.id] = c['data_emissao_certificado']
            self.mapa.add('materiais_certificado', c['id'], cert)
        Certificate.objects.bulk_create(novos)
        for cert in novos:
            cert.emitido_em = datas[cert.id]
        Certificate.objects.bulk_update(novos, ['emitido_em'])
        self.rel['certificados criados (mesmo identificador do antigo)'] += len(novos)

    # ── avaliação de eficácia ────────────────────────────────────────────────
    def _eficacia(self, d):
        tipo_login = {u['id']: u['type'] for u in d['users_customuser']}
        respostas = defaultdict(list)
        for r in d['materiais_respostaavaliacaoeficacia']:
            respostas[r['avaliacao_eficacia_id']].append(r)
        novos, datas, pares = [], {}, set()
        for a in d['materiais_avaliacaoeficacia']:
            if self.mapa.get('materiais_avaliacaoeficacia', a['id']):
                continue
            uid = self._user('users_customuser', a['usuario_id'])
            cid = self.mapa.get('materiais_pasta', a['pasta_id'])
            if not uid or not cid or (uid, cid) in pares:
                self.avisos['avaliações de eficácia não migradas (sem usuário/trilha ou repetidas)'].append(a['id'])
                continue
            pares.add((uid, cid))
            av = AvaliacaoEficacia(id=uuid.uuid4(), colaborador_id=uid, curso_id=uuid.UUID(cid))
            for r in sorted(respostas[a['id']], key=lambda x: x['data_resposta'] or a['created_at']):
                # Resposta do próprio colaborador = autoavaliação; senão ADM/DIR → RH, demais → chefia
                if r['usuario_id'] == a['usuario_id']:
                    av.eficaz_colaborador = bool(r['eficacia_qualificacao'])
                    av.justificativa_colaborador = r['justificativa_qualificacao'] or ''
                    av.colaborador_em = r['data_resposta']
                    continue
                papel = 'rh' if tipo_login.get(r['usuario_id']) in ('ADM', 'DIR') else 'chefia'
                setattr(av, f'eficaz_{papel}', bool(r['eficacia_qualificacao']))
                setattr(av, f'justificativa_{papel}', r['justificativa_qualificacao'] or '')
                setattr(av, f'{papel}_por_id', self._user('users_customuser', r['usuario_id']))
                setattr(av, f'{papel}_em', r['data_resposta'])
            if a['avaliado_chefia'] and av.eficaz_chefia is None:
                self.avisos['marcada como avaliada pela chefia, mas sem resposta registrada'].append(a['id'])
            if a['avaliado_rh'] and av.eficaz_rh is None:
                self.avisos['marcada como avaliada pelo RH, mas sem resposta registrada'].append(a['id'])
            novos.append(av)
            datas[av.id] = a['created_at']
            self.mapa.add('materiais_avaliacaoeficacia', a['id'], av)
        AvaliacaoEficacia.objects.bulk_create(novos)
        for av in novos:
            av.criada_em = datas[av.id]
        AvaliacaoEficacia.objects.bulk_update(novos, ['criada_em'])
        self.rel['avaliações de eficácia criadas'] += len(novos)
        self.rel['  … respostas aplicadas'] += sum(len(respostas[a['id']]) for a in d['materiais_avaliacaoeficacia'])

    # ── biblioteca ───────────────────────────────────────────────────────────
    def _biblioteca(self, d):
        novos, datas = [], {}
        for b in d['biblioteca_livro']:
            if self.mapa.get('biblioteca_livro', b['id']):
                continue
            item = LibraryItem(
                id=uuid.uuid4(), titulo=b['titulo'][:300],
                descricao=' · '.join(filter(None, [b['autor'], str(b['ano'] or ''), b['idioma']])),
                categoria='Livros', arquivo=b['arquivo_pdf'], tags=[b['autor']] if b['autor'] else [],
                roles_permitidas=['colaborador', 'gestor', 'rh'],
                criado_por_id=self._user('users_customuser', b['created_by_id']),
            )
            novos.append(item)
            datas[item.id] = b['created_at']
            self.mapa.add('biblioteca_livro', b['id'], item)
        LibraryItem.objects.bulk_create(novos)
        for i in novos:
            i.criado_em = datas[i.id]
        LibraryItem.objects.bulk_update(novos, ['criado_em'])
        self.rel['itens da biblioteca criados'] += len(novos)

    # ── pastas do Drive (depois de gravar) ──────────────────────────────────
    def _sincronizar_drive(self):
        from apps.courses.drive_utils import sync_drive_folder
        for c in Course.objects.filter(id__in=self.novos_cursos).exclude(drive_folder_id__isnull=True).exclude(drive_folder_id=''):
            try:
                arquivos = sync_drive_folder(c, c.drive_folder_id)
                self.rel['pastas do Drive sincronizadas'] += 1
                self.rel['  … arquivos do Drive'] += len(arquivos)
            except Exception as exc:  # noqa: BLE001
                self.avisos['pastas do Drive que falharam (compartilhar com a conta de serviço)'].append(
                    f'{c.titulo}: {str(exc)[:120]}')
