plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "app.harness.mobile"
    compileSdk = 35

    defaultConfig {
        applicationId = "app.harness.mobile"
        minSdk = 26
        targetSdk = 35
        versionCode = (System.getenv("HARNESS_VERSION_CODE") ?: "1").toInt()
        versionName = System.getenv("HARNESS_VERSION_NAME") ?: "0.1.0"
        ndk { abiFilters += "arm64-v8a" }
        // The Beta (branch "beta", HARNESS_BETA=1 in CI) is a separate app: its own id, name and
        // local server port, so it installs and runs beside the stable one without touching its data.
        // "LUMNA Dupla" (branches claude/*, HARNESS_DUPLA=1) is the same idea for the autonomy work,
        // beside both.
        val (suffix, label, port) = when {
            System.getenv("HARNESS_BETA") == "1" -> Triple(".beta", "LUMNA Beta", "8002")
            System.getenv("HARNESS_DUPLA") == "1" -> Triple(".dupla", "LUMNA Dupla", "8003")
            else -> Triple(null, "LUMNA", "8001")
        }
        applicationIdSuffix = suffix
        resValue("string", "app_name", label)
        buildConfigField("int", "HARNESS_PORT", port)
    }

    buildFeatures { buildConfig = true }

    // A fixed key is what lets a new APK install over the previous one (keeping the app's data).
    // CI passes it via HARNESS_KEYSTORE_* (see .github/workflows/android.yml); without it the build
    // falls back to the machine's debug key, which differs between CI runs.
    val keystore = System.getenv("HARNESS_KEYSTORE_FILE")?.let(::file)?.takeIf { it.isFile }
    signingConfigs {
        if (keystore != null) {
            create("release") {
                storeFile = keystore
                storePassword = System.getenv("HARNESS_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("HARNESS_KEY_ALIAS")
                keyPassword = System.getenv("HARNESS_KEY_PASSWORD") ?: System.getenv("HARNESS_KEYSTORE_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
        }
    }

    packaging {
        // PRoot and its loader are executed from the native library dir, so they must be extracted
        // to disk at install time (Android 10+ forbids exec() from the app's data dir).
        jniLibs.useLegacyPackaging = true
    }

    androidResources {
        // Keeps the rootfs asset (rootfs.bin, a gzip'd tar) stored as-is so its length is known (progress bar) and it streams fast.
        noCompress += "bin"
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin {
    compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) }
}

dependencies {
    implementation("org.apache.commons:commons-compress:1.28.0")
    // "Oi Emma" (WakeWord.kt): offline speech recognition; its native library loads through JNA.
    implementation("com.alphacephei:vosk-android:0.3.75")
    implementation("net.java.dev.jna:jna:5.18.1@aar")
    testImplementation("junit:junit:4.13.2")
}
