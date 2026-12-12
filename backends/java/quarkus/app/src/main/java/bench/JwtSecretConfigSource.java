package bench;

import org.eclipse.microprofile.config.spi.ConfigSource;

import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.Map;
import java.util.Set;

/**
 * Hands smallrye-jwt the benchmark's HS256 secret. smallrye.jwt.verify.secretkey
 * takes a JWK, and the bench passes the raw secret in JWT_SECRET, so this
 * MicroProfile Config source wraps it as {"kty":"oct","k":...} once at start.
 */
public class JwtSecretConfigSource implements ConfigSource {

    private static final String KEY = "smallrye.jwt.verify.secretkey";

    private final Map<String, String> properties;

    public JwtSecretConfigSource() {
        String secret = System.getenv("JWT_SECRET");
        if (secret == null || secret.isEmpty()) {
            properties = Map.of();
        } else {
            String k = Base64.getUrlEncoder().withoutPadding()
                    .encodeToString(secret.getBytes(StandardCharsets.UTF_8));
            properties = Map.of(KEY, "{\"kty\":\"oct\",\"alg\":\"HS256\",\"k\":\"" + k + "\"}");
        }
    }

    @Override
    public Map<String, String> getProperties() {
        return properties;
    }

    @Override
    public Set<String> getPropertyNames() {
        return properties.keySet();
    }

    @Override
    public String getValue(String propertyName) {
        return properties.get(propertyName);
    }

    @Override
    public String getName() {
        return "bench-jwt-secret";
    }

    @Override
    public int getOrdinal() {
        // Below environment variables (300) and system properties (400).
        return 275;
    }
}
