"""
CEMAG Academy — Root URL Configuration
"""
from django.contrib import admin
from django.urls import path, include
from django.conf import settings
from django.conf.urls.static import static
from django.http import JsonResponse
from drf_spectacular.views import (
    SpectacularAPIView,
    SpectacularSwaggerView,
    SpectacularRedocView,
)

def health(request):
    """Health check do Render: responde sem autenticação e sem tocar no banco."""
    return JsonResponse({'status': 'ok'})


urlpatterns = [
    path('api/health/', health),

    # Admin
    path('admin/', admin.site.urls),

    # API v1
    path('api/v1/auth/',          include('apps.accounts.urls')),
    path('api/v1/courses/',       include('apps.courses.urls')),
    path('api/v1/progress/',      include('apps.progress.urls')),
    path('api/v1/certificates/',  include('apps.certificates.urls')),
    path('api/v1/library/',       include('apps.library.urls')),
    path('api/v1/notifications/', include('apps.notifications.urls')),
    path('api/v1/audit/',         include('apps.audit.urls')),
    path('api/v1/dashboard/',     include('apps.dashboard.urls')),
    path('api/v1/acervo/',        include('apps.acervo.urls')),
    path('api/v1/eficacia/',      include('apps.eficacia.urls')),

    # OpenAPI / Swagger
    path('api/schema/',        SpectacularAPIView.as_view(),         name='schema'),
    path('api/docs/',          SpectacularSwaggerView.as_view(url_name='schema'), name='swagger-ui'),
    path('api/redoc/',         SpectacularRedocView.as_view(url_name='schema'),   name='redoc'),
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
    urlpatterns += static(settings.STATIC_URL, document_root=settings.STATIC_ROOT)
