from django.db import migrations, models


class Migration(migrations.Migration):
    """Records the unmanaged app_mix models; creates no tables."""

    initial = True
    dependencies = []

    operations = [
        migrations.CreateModel(
            name="AppUser",
            fields=[
                ("id", models.IntegerField(primary_key=True, serialize=False)),
                ("name", models.TextField()),
                ("email", models.TextField()),
                ("bio", models.TextField()),
            ],
            options={"db_table": "app_user", "managed": False},
        ),
        migrations.CreateModel(
            name="Post",
            fields=[
                ("id", models.BigAutoField(primary_key=True, serialize=False)),
                ("title", models.TextField()),
                ("body", models.TextField()),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("user", models.ForeignKey(db_column="user_id", on_delete=models.DO_NOTHING, to="posts.appuser")),
            ],
            options={"db_table": "post", "managed": False},
        ),
    ]
