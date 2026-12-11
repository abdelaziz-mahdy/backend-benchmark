FROM ruby:4.0.10-slim-trixie AS build
# Compilers for the native extensions (puma, nio4r); pg ships a precompiled gem.
RUN apt-get update && apt-get install -y --no-install-recommends build-essential \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV BUNDLE_DEPLOYMENT=1 BUNDLE_WITHOUT=development:test BUNDLE_PATH=/usr/local/bundle
COPY Gemfile Gemfile.lock ./
RUN bundle install --jobs 4

FROM ruby:4.0.10-slim-trixie
WORKDIR /app
ENV BUNDLE_DEPLOYMENT=1 BUNDLE_WITHOUT=development:test BUNDLE_PATH=/usr/local/bundle \
    RACK_ENV=production RUBY_YJIT_ENABLE=1
COPY --from=build /usr/local/bundle /usr/local/bundle
COPY . .
EXPOSE 8000
CMD ["sh", "start.sh"]
