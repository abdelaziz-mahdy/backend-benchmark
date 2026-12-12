# frozen_string_literal: true

class ApplicationController < ActionController::API
  # Read params straight from the JSON body; no copy under a model key.
  wrap_parameters false
end
