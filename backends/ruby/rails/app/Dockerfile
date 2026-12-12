FROM ruby:4.0.10-slim-trixie AS build
# Compilers for the native extensions (puma, nio4r, ...); pg and nokogiri ship precompiled gems.
RUN apt-get update && apt-get install -y --no-install-recommends build-essential \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV BUNDLE_DEPLOYMENT=1 BUNDLE_WITHOUT=development:test BUNDLE_PATH=/usr/local/bundle
COPY Gemfile Gemfile.lock ./
RUN bundle install --jobs 4

FROM ruby:4.0.10-slim-trixie
WORKDIR /app
# SECRET_KEY_BASE: no sessions, cookies or encrypted data, so any value will do.
ENV BUNDLE_DEPLOYMENT=1 BUNDLE_WITHOUT=development:test BUNDLE_PATH=/usr/local/bundle \
    RAILS_ENV=production RACK_ENV=production RAILS_MAX_THREADS=10 RUBY_YJIT_ENABLE=1 \
    SECRET_KEY_BASE=benchmark-not-secret
COPY --from=build /usr/local/bundle /usr/local/bundle
COPY . .
EXPOSE 8000
CMD ["sh", "start.sh"]
