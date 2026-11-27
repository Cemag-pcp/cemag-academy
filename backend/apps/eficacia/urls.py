from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import AvaliacaoEficaciaViewSet

router = DefaultRouter()
router.register(r'', AvaliacaoEficaciaViewSet, basename='avaliacao-eficacia')

urlpatterns = [
    path('', include(router.urls)),
]
