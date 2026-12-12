# frozen_string_literal: true

# app_mix post; the benchmark's database init script creates and fills the
# table. Active Record stamps created_at on create (the table has no
# updated_at). No belongs_to: its presence check would load the user on every
# insert, and user_id always comes from a verified token.
class Post < ApplicationRecord
  self.table_name = "post"

  validates :title, length: { in: 1..200 }
  validates :body, length: { in: 1..5000 }
end
