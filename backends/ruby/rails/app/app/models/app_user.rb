# frozen_string_literal: true

# app_mix user; the benchmark's database init script creates and fills the table.
class AppUser < ApplicationRecord
  self.table_name = "app_user"
end
