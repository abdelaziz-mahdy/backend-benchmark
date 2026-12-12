defmodule Notes.Repo.Migrations.CreateNotes do
  use Ecto.Migration

  def change do
    create table(:notes) do
      add :title, :text, null: false
      add :content, :text, null: false
    end
  end
end
