import groovy.json.JsonSlurper

plugins {
    id("com.android.application")
}

// one version number for the desktop and the phone app
val release = (JsonSlurper().parse(rootDir.resolve("../package.json")) as Map<*, *>)["version"] as String
val (major, minor, patch) = release.split(".").map { it.toInt() }

android {
    namespace = "io.github.mayurkharad.paperloom"
    compileSdk = 37

    defaultConfig {
        applicationId = "io.github.mayurkharad.paperloom"
        minSdk = 29
        targetSdk = 36
        versionCode = major * 10000 + minor * 100 + patch
        versionName = release
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    // The upload key is never kept in this repository. Without it the bundle is built unsigned.
    val key = System.getenv("PAPERLOOM_KEYSTORE")
    signingConfigs {
        if (key != null) create("upload") {
            storeFile = file(key)
            storePassword = System.getenv("PAPERLOOM_KEYSTORE_PASSWORD")
            keyAlias = "upload"
            keyPassword = System.getenv("PAPERLOOM_KEYSTORE_PASSWORD")
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.findByName("upload")
        }
        // the release app, signed so that it can be installed directly to try it out
        create("trial") {
            initWith(getByName("release"))
            signingConfig = signingConfigs.getByName("debug")
            matchingFallbacks += "release"
        }
    }

    // the screens and the PDF engine, made by "npm run build:mobile"
    sourceSets["main"].assets.directories.add("../../out/android")

    sourceSets["androidTest"].assets.directories.add("../../out/android-test")

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures { buildConfig = true }
    lint {
        warningsAsErrors = false
        abortOnError = true
        checkReleaseBuilds = true
        htmlReport = true
    }
}

dependencies {
    implementation("androidx.activity:activity:1.13.1")
    implementation("androidx.webkit:webkit:1.18.0")
    androidTestImplementation("androidx.test:runner:1.7.0")
    androidTestImplementation("androidx.test:core:1.7.0")
    androidTestImplementation("androidx.test.ext:junit:1.3.0")
}
