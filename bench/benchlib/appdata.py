"""The app_mix scenario's fixed data and login tokens.

The data lives in bench/sql/app_schema.sql (Postgres runs it on first start);
the numbers here must match it. Tokens are HS256 JWTs the bench signs itself,
one per user, so no backend needs a login route. scenarios/lib.js builds the
same tokens byte for byte for k6.
"""
import base64
import bisect
import functools
import hashlib
import hmac
import itertools

# Also in compose.yaml (JWT_SECRET on the benchmark service) and scenarios/lib.js.
# At least 32 bytes: HS256 wants a 256-bit key, and some JWT libraries (Nimbus,
# behind Spring Security) refuse a shorter one.
JWT_SECRET = "bench-app-mix-secret-not-a-real-secret"
IAT = 1767225600  # 2026-01-01T00:00:00Z
EXP = 4102444800  # 2100-01-01T00:00:00Z
USERS = 1000
POSTS_PER_USER = 50
POSTS = USERS * POSTS_PER_USER
FEED_LIMIT = 20
# The body of every post the load creates: about the size of a seeded one.
POST_TITLE = "Sample Post"
POST_BODY = (
    "This is the body of a sample post written during the benchmark. It is "
    "about as long as the seeded posts, so a reply that echoes it back costs "
    "what a real one would. Nothing in it matters; only its length does, and "
    "every backend receives exactly the same bytes for every write it serves."
)

_HEADER = '{"alg":"HS256","typ":"JWT"}'


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def token(user_id: int, secret: str = JWT_SECRET, exp: int = EXP) -> str:
    """Compact HS256 JWT with claims sub (the id as a string), iat and exp."""
    payload = f'{{"sub":"{user_id}","iat":{IAT},"exp":{exp}}}'
    signing_input = f"{_b64(_HEADER.encode())}.{_b64(payload.encode())}"
    sig = hmac.new(secret.encode(), signing_input.encode(), hashlib.sha256).digest()
    return f"{signing_input}.{_b64(sig)}"


@functools.lru_cache(maxsize=None)
def user_token(user_id: int) -> str:
    """token(user_id) with the bench secret, built once per user."""
    return token(user_id)


# Zipf with s = 1: user k is drawn with weight 1/k, so a few users are hot.
_CUMULATIVE = list(itertools.accumulate(1 / k for k in range(1, USERS + 1)))


def zipf_user(rand) -> int:
    """A user id in 1..USERS, drawn Zipf-like from a random.Random."""
    return 1 + bisect.bisect_left(_CUMULATIVE, rand.random() * _CUMULATIVE[-1])
