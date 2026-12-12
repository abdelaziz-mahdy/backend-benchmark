FROM maven:3.9.16-eclipse-temurin-25 AS build
WORKDIR /app
COPY pom.xml .
RUN mvn dependency:go-offline -B -q
COPY src ./src
RUN mvn package -DskipTests -B -q

# JVM mode, fast-jar (Quarkus' default packaging), prod profile.
FROM eclipse-temurin:25.0.5.1_2-jre
WORKDIR /app
COPY --from=build /app/target/quarkus-app/ quarkus-app/
EXPOSE 8000
ENV QUARKUS_PROFILE=prod
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=75", "-jar", "quarkus-app/quarkus-run.jar"]
