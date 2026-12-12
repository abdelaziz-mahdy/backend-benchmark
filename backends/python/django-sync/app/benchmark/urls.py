from django.urls import path

from notes import views
from posts import views as app_mix

urlpatterns = [
    path("health", views.health),
    path("no_db_endpoint/", views.no_db_endpoint),
    path("notes/", views.notes),
    path("notes/<int:note_id>", views.note_detail),
    # app_mix, behind a JWT check (posts/views.py)
    path("feed/", app_mix.feed),
    path("posts/", app_mix.create_post),
    path("posts/<int:post_id>", app_mix.post_detail),
]
