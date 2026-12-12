"""The app_mix tables. The benchmark's database init script creates and fills
them (bench/sql/app_schema.sql), so the models are unmanaged: Django reads and
writes them but its migrations never create or alter them."""
from django.db import models


class AppUser(models.Model):
    id = models.IntegerField(primary_key=True)
    name = models.TextField()
    email = models.TextField()
    bio = models.TextField()

    class Meta:
        managed = False
        db_table = "app_user"


class Post(models.Model):
    id = models.BigAutoField(primary_key=True)
    user = models.ForeignKey(AppUser, models.DO_NOTHING, db_column="user_id")
    title = models.TextField()
    body = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        managed = False
        db_table = "post"
