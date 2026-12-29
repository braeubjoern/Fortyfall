// The server library. The Android app includes this build (includeBuild) and wraps it in a plugin, so this
// file must not need the Android SDK. Java 17 bytecode; the code uses only APIs of Android API 26.
plugins {
    kotlin("jvm") version "2.3.21"
}

group = "io.github.braeubjoern.fortyfall"
version = "0.1.0"

repositories {
    mavenCentral()
}

kotlin {
    explicitApi()
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}

dependencies {
    // Netty 4.1 needs only Java 6 class files and no VarHandle, so it runs on Android API 26. Its WebSocket and
    // HTTP classes come with this artifact; no native transport is used.
    implementation("io.netty:netty-codec-http:4.1.142.Final")

    testImplementation("org.junit.jupiter:junit-jupiter:6.1.3")
    testRuntimeOnly("org.junit.platform:junit-platform-launcher:6.1.3")
}

tasks.test {
    useJUnitPlatform()
    // Android runs Netty without sun.misc.Unsafe in some builds: the tests run once with -PnettyNoUnsafe=true.
    systemProperty("io.netty.noUnsafe", providers.gradleProperty("nettyNoUnsafe").getOrElse("false"))
}
