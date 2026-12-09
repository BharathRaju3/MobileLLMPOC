# syntax=docker/dockerfile:1.7
#
# MobileLLM build & dev toolchain.
#
#   Build an installable APK (JS bundled in, no Metro needed):
#     docker build --target apk --output type=local,dest=./dist .
#
#   Dev client APK (loads JS from Metro, hot reload):
#     docker build --target apk --build-arg VARIANT=debug --output type=local,dest=./dist .
#
#   adb + Metro for the phone: see docker-compose.yml.
#
# Versions follow React Native 0.83 / Expo SDK 55
# (node_modules/react-native/gradle/libs.versions.toml). JDK 21 because the
# litertlm-android AAR is compiled for Java 21.

ARG NODE_VERSION=24
ARG JDK_IMAGE=eclipse-temurin:21-jdk-noble

FROM node:${NODE_VERSION}-bookworm-slim AS node

# ---------------------------------------------------------------- toolchain --
FROM ${JDK_IMAGE} AS toolchain

ARG ANDROID_CMDLINE_TOOLS=17093898
ARG ANDROID_PLATFORM=android-36
ARG ANDROID_BUILD_TOOLS=36.0.0
ARG ANDROID_NDK=27.1.12297006
# react-native-litert-lm sets no ndkVersion, so AGP 8.12 uses its default NDK
ARG ANDROID_NDK_LITERT=27.0.12077973
ARG ANDROID_CMAKE=3.22.1

ENV ANDROID_HOME=/opt/android-sdk \
    ANDROID_SDK_ROOT=/opt/android-sdk \
    GRADLE_USER_HOME=/root/.gradle \
    NODE_ENV=development \
    EXPO_NO_TELEMETRY=1 \
    CI=1
ENV PATH=${PATH}:${ANDROID_HOME}/cmdline-tools/latest/bin:${ANDROID_HOME}/platform-tools

RUN apt-get update \
 && apt-get install -y --no-install-recommends unzip git ca-certificates curl \
 && rm -rf /var/lib/apt/lists/*

# Node from the official image (same glibc family as noble).
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s /usr/local/lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
 && ln -s /usr/local/lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx \
 && node --version && npm --version

RUN mkdir -p ${ANDROID_HOME}/cmdline-tools \
 && curl -fsSL -o /tmp/tools.zip "https://dl.google.com/android/repository/commandlinetools-linux-${ANDROID_CMDLINE_TOOLS}_latest.zip" \
 && unzip -q /tmp/tools.zip -d ${ANDROID_HOME}/cmdline-tools \
 && mv ${ANDROID_HOME}/cmdline-tools/cmdline-tools ${ANDROID_HOME}/cmdline-tools/latest \
 && rm /tmp/tools.zip \
 && yes | sdkmanager --licenses > /dev/null \
 && sdkmanager --install \
      "platform-tools" \
      "platforms;${ANDROID_PLATFORM}" \
      "build-tools;${ANDROID_BUILD_TOOLS}" \
      "ndk;${ANDROID_NDK}" \
      "ndk;${ANDROID_NDK_LITERT}" \
      "cmake;${ANDROID_CMAKE}" > /dev/null \
 && adb --version

# React Native's Gradle plugin and expo-modules-core ask for a JDK 17 toolchain
# (kotlin.jvmToolchain(17)). Ship one where Gradle auto-detects it, so Gradle
# never tries to download one (RN 0.83's foojay 0.5.0 crashes on Gradle 9).
COPY --from=eclipse-temurin:17-jdk-noble /opt/java/openjdk /usr/lib/jvm/temurin-17-jdk

WORKDIR /app

# --------------------------------------------------------------------- deps --
FROM toolchain AS deps
COPY package.json package-lock.json ./
# npm ci runs patch-package (postinstall), which needs the patches first
COPY patches ./patches
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund

# -------------------------------------------------------------------- build --
FROM deps AS build
ARG VARIANT=release
# Where the Gradle wrapper downloads Gradle from. The default redirects to
# GitHub's release CDN; on networks where that is slow, pass a mirror, e.g.
#   --build-arg GRADLE_DIST_BASE=https://mirrors.cloud.tencent.com/gradle
# Safe either way: the wrapper checks the zip against the SHA-256 that
# services.gradle.org publishes (fetched below), so a mirror can't swap it.
ARG GRADLE_DIST_BASE=https://services.gradle.org/distributions
COPY . .
# Generate the native project from app.json + config plugins (android/ is never
# copied in; see .dockerignore), then build only arm64-v8a: LiteRT-LM is
# arm64-only, and one ABI keeps the APK small (NFR #47).
RUN npx expo prebuild --platform android --clean --no-install \
 && sed -i 's/^org.gradle.jvmargs=.*/org.gradle.jvmargs=-Xmx4g -XX:MaxMetaspaceSize=1g/' android/gradle.properties \
 && sed -i 's/^reactNativeArchitectures=.*/reactNativeArchitectures=arm64-v8a/' android/gradle.properties \
 && printf '\norg.gradle.java.installations.auto-download=false\n' >> android/gradle.properties \
 # Flaky networks drop Maven downloads mid-handshake: retry more, with longer backoff
 && printf 'systemProp.org.gradle.internal.repository.max.retries=8\nsystemProp.org.gradle.internal.repository.initial.backoff=2000\nsystemProp.org.gradle.internal.http.connectionTimeout=120000\nsystemProp.org.gradle.internal.http.socketTimeout=120000\n' >> android/gradle.properties \
 && WRAPPER=android/gradle/wrapper/gradle-wrapper.properties \
 && DIST=$(sed -n 's#^distributionUrl=.*/##p' $WRAPPER) \
 && SHA=$(curl -fsSL --retry 3 "https://services.gradle.org/distributions/${DIST}.sha256") \
 && echo "Gradle ${DIST} sha256=${SHA} from ${GRADLE_DIST_BASE}" \
 && sed -i "s#^distributionUrl=.*#distributionUrl=${GRADLE_DIST_BASE}/${DIST}#" $WRAPPER \
 && sed -i 's/^networkTimeout=.*/networkTimeout=120000/' $WRAPPER \
 && echo "distributionSha256Sum=${SHA}" >> $WRAPPER \
 && cat $WRAPPER
RUN --mount=type=cache,target=/root/.gradle \
    cd android \
 && TASK="assemble$(echo ${VARIANT} | sed 's/./\U&/')" \
 && ./gradlew --no-daemon --build-cache --continue --console=plain "${TASK}" \
 && mkdir -p /out \
 && cp app/build/outputs/apk/${VARIANT}/app-${VARIANT}.apk /out/MobileLLM-Alpha-${VARIANT}.apk \
 && ls -la /out

# ---------------------------------------------------------------------- apk --
FROM scratch AS apk
COPY --from=build /out/ /
