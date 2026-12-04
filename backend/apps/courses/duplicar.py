"""Duplicar uma trilha como rascunho, para aproveitar material e configurações.

Copia a trilha com módulos, aulas (e arquivos), prova (questões e
alternativas) e arquivos do Drive. Não copia nada de quem fez a trilha:
progresso, tentativas, certificados, discussões e avaliações de eficácia
ficam só na original. A cópia nasce como rascunho (não publicada), na versão 1,
criada por quem duplicou.

Os arquivos das aulas não são copiados no storage: a cópia aponta para o
mesmo arquivo. Por isso a exclusão de arquivo de aula só apaga o arquivo
físico quando nenhuma outra aula usa (ver `arquivo_em_uso`).
"""
from django.db import transaction

from .models import Assessment, Course, DriveFile, Lesson, LessonFile, Module, Question, QuestionOption

SUFIXO_COPIA = ' (cópia)'


def _titulo_copia(titulo, max_length):
    return titulo[: max_length - len(SUFIXO_COPIA)] + SUFIXO_COPIA


def _duplicar_avaliacao(avaliacao):
    if avaliacao is None:
        return None
    nova = Assessment.objects.create(
        titulo=avaliacao.titulo,
        nota_minima_aprovacao=avaliacao.nota_minima_aprovacao,
        tentativas_permitidas=avaliacao.tentativas_permitidas,
    )
    for questao in avaliacao.questoes.all().prefetch_related('opcoes'):
        nova_questao = Question.objects.create(
            avaliacao=nova,
            texto=questao.texto,
            tipo=questao.tipo,
            resposta_correta=questao.resposta_correta,
            peso=questao.peso,
        )
        QuestionOption.objects.bulk_create([
            QuestionOption(questao=nova_questao, texto=opcao.texto, correta=opcao.correta)
            for opcao in questao.opcoes.all()
        ])
    return nova


@transaction.atomic
def duplicar_trilha(curso, usuario):
    """Cria e devolve a cópia (rascunho) de `curso`, criada por `usuario`."""
    titulo_max = Course._meta.get_field('titulo').max_length
    nova = Course.objects.create(
        titulo=_titulo_copia(curso.titulo, titulo_max),
        descricao=curso.descricao, escopo=curso.escopo,
        thumbnail=curso.thumbnail.name if curso.thumbnail else None,
        carga_horaria=curso.carga_horaria,
        avaliacao=_duplicar_avaliacao(curso.avaliacao),
        obrigatorio=curso.obrigatorio,
        prazo=curso.prazo,
        departamentos_alvo=list(curso.departamentos_alvo or []),
        cargos_alvo=list(curso.cargos_alvo or []),
        roles_alvo=list(curso.roles_alvo or []),
        versao=1,
        publicado=False,
        criado_por=usuario,
        categoria=curso.categoria,
        tags=list(curso.tags or []),
        instrutor=curso.instrutor,
        modalidade=curso.modalidade,
        drive_folder_id=curso.drive_folder_id,
        drive_last_sync=curso.drive_last_sync,
    )
    nova.colaboradores_alvo.set(curso.colaboradores_alvo.all())

    for modulo in curso.modulos.all().prefetch_related('aulas__arquivos'):
        novo_modulo = Module.objects.create(
            curso=nova, titulo=modulo.titulo, descricao=modulo.descricao, ordem=modulo.ordem,
        )
        for aula in modulo.aulas.all():
            nova_aula = Lesson.objects.create(
                modulo=novo_modulo,
                titulo=aula.titulo,
                descricao=aula.descricao,
                tipo=aula.tipo,
                conteudo=aula.conteudo,
                duracao=aula.duracao,
                ordem=aula.ordem,
            )
            LessonFile.objects.bulk_create([
                LessonFile(
                    aula=nova_aula,
                    arquivo=arquivo.arquivo.name,
                    nome=arquivo.nome,
                    tipo=arquivo.tipo,
                    tamanho=arquivo.tamanho,
                    ordem=arquivo.ordem,
                )
                for arquivo in aula.arquivos.all()
            ])

    DriveFile.objects.bulk_create([
        DriveFile(
            course=nova,
            drive_id=f.drive_id,
            name=f.name,
            mime_type=f.mime_type,
            category=f.category,
            web_view_link=f.web_view_link,
            thumbnail_link=f.thumbnail_link,
            size=f.size,
            modified_at=f.modified_at,
            order=f.order,
        )
        for f in curso.drive_files.all()
    ])
    return nova


def arquivo_em_uso(nome_arquivo, exceto_id=None):
    """True se outra aula (de qualquer trilha) ainda usa o arquivo no storage."""
    if not nome_arquivo:
        return False
    qs = LessonFile.objects.filter(arquivo=nome_arquivo)
    if exceto_id is not None:
        qs = qs.exclude(id=exceto_id)
    return qs.exists()
