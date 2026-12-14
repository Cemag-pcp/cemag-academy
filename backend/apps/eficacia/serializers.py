from rest_framework import serializers

from .models import AvaliacaoEficacia


class AvaliacaoEficaciaSerializer(serializers.ModelSerializer):
    colaborador_nome      = serializers.CharField(source='colaborador.nome', read_only=True)
    colaborador_matricula = serializers.CharField(source='colaborador.matricula', read_only=True)
    colaborador_setor     = serializers.CharField(source='colaborador.departamento', read_only=True)
    colaborador_cargo     = serializers.CharField(source='colaborador.cargo', read_only=True)
    curso_titulo          = serializers.CharField(source='curso.titulo', read_only=True)
    chefia_por_nome       = serializers.CharField(source='chefia_por.nome', read_only=True, default='')
    rh_por_nome           = serializers.CharField(source='rh_por.nome', read_only=True, default='')
    status                = serializers.CharField(read_only=True)
    data_conclusao        = serializers.SerializerMethodField()

    class Meta:
        model  = AvaliacaoEficacia
        fields = [
            'id', 'colaborador', 'colaborador_nome', 'colaborador_matricula', 'colaborador_setor',
            'colaborador_cargo', 'curso', 'curso_titulo', 'criada_em', 'data_conclusao', 'status',
            'eficaz_colaborador', 'justificativa_colaborador', 'colaborador_em',
            'eficaz_chefia', 'justificativa_chefia', 'chefia_por', 'chefia_por_nome', 'chefia_em',
            'eficaz_rh', 'justificativa_rh', 'rh_por', 'rh_por_nome', 'rh_em',
        ]
        read_only_fields = fields

    def get_data_conclusao(self, obj):
        datas = self.context.get('datas_conclusao') or {}
        d = datas.get((obj.colaborador_id, obj.curso_id))
        return d.isoformat() if d else None


class AvaliarSerializer(serializers.Serializer):
    eficaz        = serializers.BooleanField()
    justificativa = serializers.CharField(allow_blank=True, required=False, default='')

    def validate(self, attrs):
        if not attrs['eficaz'] and not attrs.get('justificativa', '').strip():
            raise serializers.ValidationError({'justificativa': 'Explique por que o treinamento não foi eficaz.'})
        return attrs
