from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer
from .models import User, Permission, Department, Cargo

# Tamanho mínimo da senha: 4, para permitir usar a matrícula como senha inicial
SENHA_MINIMA = 4


class PermissionSerializer(serializers.ModelSerializer):
    class Meta:
        model = Permission
        exclude = ['id']


class UserSerializer(serializers.ModelSerializer):
    permissions = PermissionSerializer(source='permissions_obj', read_only=True)
    lider_nome  = serializers.CharField(source='lider.nome', read_only=True, default='')

    class Meta:
        model = User
        fields = [
            'id', 'matricula', 'nome', 'email', 'cargo', 'departamento',
            'role', 'status', 'avatar', 'data_admissao', 'lider', 'lider_nome',
            'permissions', 'date_joined',
        ]
        read_only_fields = ['id', 'date_joined']


class _LiderMixin:
    """O líder precisa ser gestor ou RH, ativo, e não pode ser a própria pessoa."""

    def validate_lider(self, value):
        if value is None:
            return value
        if value.role not in (User.Role.GESTOR, User.Role.RH) or value.status != User.Status.ATIVO:
            raise serializers.ValidationError('O líder precisa ser um gestor ou RH ativo.')
        if self.instance is not None and value.pk == self.instance.pk:
            raise serializers.ValidationError('A pessoa não pode ser líder dela mesma.')
        return value


class UserCreateSerializer(_LiderMixin, serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, min_length=SENHA_MINIMA,
        error_messages={'min_length': f'A senha deve ter pelo menos {SENHA_MINIMA} caracteres.'})

    class Meta:
        model = User
        fields = [
            'matricula', 'nome', 'email', 'password', 'cargo',
            'departamento', 'role', 'status', 'data_admissao', 'lider',
        ]

    def validate(self, attrs):
        # Colaborador sempre entra com o líder definido (é quem acompanha o time dele)
        if attrs.get('role', User.Role.COLABORADOR) == User.Role.COLABORADOR and not attrs.get('lider'):
            raise serializers.ValidationError({'lider': 'Escolha o líder do colaborador.'})
        return attrs

    def create(self, validated_data):
        password = validated_data.pop('password')
        user = User(**validated_data)
        user.set_password(password)
        user.save()
        return user


class UserUpdateSerializer(_LiderMixin, serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ['nome', 'cargo', 'departamento', 'role', 'status', 'data_admissao', 'avatar', 'lider']


AVATAR_MAX_BYTES = 2 * 1024 * 1024


class _AvatarMixin:
    def validate_avatar(self, value):
        if value and value.size > AVATAR_MAX_BYTES:
            raise serializers.ValidationError('A foto deve ter no máximo 2 MB.')
        return value


class MeAvatarSerializer(_AvatarMixin, serializers.ModelSerializer):
    """Usuário básico (colaborador): só pode trocar a própria foto."""
    class Meta:
        model = User
        fields = ['avatar']


class MePerfilSerializer(_AvatarMixin, serializers.ModelSerializer):
    """RH/Gestor no próprio perfil: nome, cargo e foto (nunca role/status)."""
    class Meta:
        model = User
        fields = ['nome', 'cargo', 'avatar']


class ChangePasswordSerializer(serializers.Serializer):
    old_password = serializers.CharField(write_only=True)
    new_password = serializers.CharField(write_only=True, min_length=SENHA_MINIMA,
        error_messages={'min_length': f'A senha deve ter pelo menos {SENHA_MINIMA} caracteres.'})

    def validate_old_password(self, value):
        user = self.context['request'].user
        if not user.check_password(value):
            raise serializers.ValidationError('Senha atual incorreta.')
        return value


class CustomTokenObtainPairSerializer(TokenObtainPairSerializer):
    def validate(self, attrs):
        data = super().validate(attrs)
        data['user'] = UserSerializer(self.user).data
        return data


class CargoMiniSerializer(serializers.ModelSerializer):
    class Meta:
        model = Cargo
        fields = ['id', 'nome']


class DepartmentSerializer(serializers.ModelSerializer):
    gestor_nome = serializers.CharField(source='gestor.nome', read_only=True)
    cargos      = CargoMiniSerializer(many=True, read_only=True)

    class Meta:
        model = Department
        fields = ['id', 'nome', 'gestor', 'gestor_nome', 'colaboradores', 'cargos']


class CargoSerializer(serializers.ModelSerializer):
    setores = serializers.PrimaryKeyRelatedField(many=True, queryset=Department.objects.all())
    setores_nomes = serializers.SerializerMethodField()

    class Meta:
        model = Cargo
        fields = ['id', 'nome', 'descricao', 'ativo', 'setores', 'setores_nomes']

    def get_setores_nomes(self, obj):
        return sorted(s.nome for s in obj.setores.all())

    def validate_setores(self, value):
        if not value:
            raise serializers.ValidationError('Informe ao menos um setor.')
        return value
