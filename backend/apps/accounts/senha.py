"""
"Esqueci minha senha": envia por e-mail um link para criar uma senha nova.

POST /auth/esqueci-senha/      {identificador: matrícula ou e-mail}
POST /auth/redefinir-senha/    {uid, token, nova_senha}

A resposta do primeiro é sempre a mesma, exista a matrícula ou não, para não
revelar quem tem cadastro. O link usa o gerador de tokens do Django: vale por
PASSWORD_RESET_TIMEOUT e deixa de valer assim que a senha é trocada.
"""
import logging
from urllib.parse import urlencode

from django.conf import settings
from django.contrib.auth.tokens import default_token_generator
from django.core.mail import EmailMultiAlternatives
from django.utils.encoding import force_bytes, force_str
from django.utils.html import escape
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode
from rest_framework import permissions, serializers, status
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from .models import User
from .serializers import SENHA_MINIMA

log = logging.getLogger(__name__)

MENSAGEM_ENVIO = (
    'Se essa matrícula tiver um e-mail cadastrado, enviamos um link para criar uma nova senha. '
    'Não recebeu em alguns minutos? Confira a caixa de spam ou procure o RH.'
)


def _url_do_site(request):
    if settings.FRONTEND_URL:
        return settings.FRONTEND_URL.rstrip('/')
    origem = request.headers.get('Origin') or ''
    if origem.startswith(('http://', 'https://')):
        return origem.rstrip('/')
    return 'http://localhost:3000'


def _enviar_link(user, request):
    uid = urlsafe_base64_encode(force_bytes(user.pk))
    token = default_token_generator.make_token(user)
    link = f"{_url_do_site(request)}/redefinir-senha/?{urlencode({'uid': uid, 'token': token})}"
    horas = settings.PASSWORD_RESET_TIMEOUT // 3600
    primeiro_nome = (user.nome or '').split(' ')[0].title() or 'colaborador'

    texto = (
        f'Olá, {primeiro_nome}!\n\n'
        f'Recebemos um pedido para criar uma nova senha no Cemag Academy (matrícula {user.matricula}).\n\n'
        f'Para criar a nova senha, abra o link abaixo (vale por {horas} horas):\n{link}\n\n'
        'Se não foi você que pediu, ignore este e-mail: sua senha continua a mesma.\n'
    )
    html = f"""\
<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;color:#1f2937">
  <h2 style="margin:0 0 16px">Cemag Academy</h2>
  <p>Olá, {escape(primeiro_nome)}!</p>
  <p>Recebemos um pedido para criar uma nova senha no Cemag Academy
     (matrícula <strong>{escape(user.matricula)}</strong>).</p>
  <p style="margin:24px 0">
    <a href="{escape(link)}" style="background:#16a34a;color:#fff;text-decoration:none;
       padding:12px 20px;border-radius:6px;display:inline-block;font-weight:bold">Criar nova senha</a>
  </p>
  <p style="font-size:13px;color:#6b7280">O link vale por {horas} horas. Se o botão não funcionar,
     copie e cole este endereço no navegador:<br><span style="word-break:break-all">{escape(link)}</span></p>
  <p style="font-size:13px;color:#6b7280">Se não foi você que pediu, ignore este e-mail:
     sua senha continua a mesma.</p>
</div>"""
    msg = EmailMultiAlternatives('Cemag Academy — criar nova senha', texto, to=[user.email])
    msg.attach_alternative(html, 'text/html')
    msg.send()


class EsqueciSenhaView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'senha'

    def post(self, request):
        ident = str(request.data.get('identificador') or '').strip()
        if not ident:
            return Response({'detail': 'Informe sua matrícula.'}, status=status.HTTP_400_BAD_REQUEST)

        if '@' in ident:
            usuarios = User.objects.filter(email__iexact=ident)
        else:
            usuarios = User.objects.filter(matricula=ident)
        usuarios = usuarios.filter(status='ativo', is_active=True).exclude(email='')

        for user in usuarios:
            try:
                _enviar_link(user, request)
            except Exception:  # falha de SMTP não pode revelar nada nem derrubar a tela
                log.exception('Falha ao enviar e-mail de redefinição de senha (usuário %s)', user.pk)
                return Response(
                    {'detail': 'Não foi possível enviar o e-mail agora. Tente de novo mais tarde ou procure o RH.'},
                    status=status.HTTP_503_SERVICE_UNAVAILABLE,
                )
        return Response({'detail': MENSAGEM_ENVIO})


class _RedefinirSerializer(serializers.Serializer):
    uid = serializers.CharField()
    token = serializers.CharField()
    nova_senha = serializers.CharField(min_length=SENHA_MINIMA, error_messages={
        'min_length': f'A senha deve ter pelo menos {SENHA_MINIMA} caracteres.'})


LINK_INVALIDO = 'Este link é inválido ou já expirou. Peça um novo em "Esqueceu a senha?".'


def _usuario_do_link(uid, token):
    try:
        user = User.objects.get(pk=force_str(urlsafe_base64_decode(uid)), status='ativo', is_active=True)
    except Exception:
        return None
    return user if default_token_generator.check_token(user, token) else None


class RedefinirSenhaView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'senha'

    def get(self, request):
        """Confere o link antes de mostrar o formulário (devolve o nome para a saudação)."""
        user = _usuario_do_link(request.query_params.get('uid', ''), request.query_params.get('token', ''))
        if not user:
            return Response({'detail': LINK_INVALIDO}, status=status.HTTP_400_BAD_REQUEST)
        return Response({'nome': user.nome, 'matricula': user.matricula})

    def post(self, request):
        ser = _RedefinirSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        user = _usuario_do_link(ser.validated_data['uid'], ser.validated_data['token'])
        if not user:
            return Response({'detail': LINK_INVALIDO}, status=status.HTTP_400_BAD_REQUEST)
        user.set_password(ser.validated_data['nova_senha'])
        user.save(update_fields=['password'])
        return Response({'detail': 'Senha alterada. Entre com a matrícula e a nova senha.',
                         'matricula': user.matricula})
