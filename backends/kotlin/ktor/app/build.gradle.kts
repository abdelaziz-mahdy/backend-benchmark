plugins {
    kotlin("jvm") version "2.5.0"
    kotlin("plugin.serialization") version "2.5.0"
    id("io.ktor.plugin") version "3.6.2"
}

group = "bench"
version = "1.0.0"

application {
    mainClass.set("bench.ApplicationKt")
}

kotlin {
    jvmToolchain(25)
}

ktor {
    fatJar {
        archiveFileName.set("app.jar")
    }
}

repositories {
    mavenCentral()
}

dependencies {
    implementation("io.ktor:ktor-server-core:3.6.2")
    implementation("io.ktor:ktor-server-netty:3.6.2")
    implementation("io.ktor:ktor-server-content-negotiation:3.6.2")
    implementation("io.ktor:ktor-serialization-kotlinx-json:3.6.2")
    // app_mix: the JWT login check and request body checks
    implementation("io.ktor:ktor-server-auth:3.6.2")
    implementation("io.ktor:ktor-server-auth-jwt:3.6.2")
    implementation("io.ktor:ktor-server-request-validation:3.6.2")
    implementation("com.zaxxer:HikariCP:7.1.0")
    implementation("org.postgresql:postgresql:42.7.15")
    implementation("org.slf4j:slf4j-simple:2.0.20")
}
