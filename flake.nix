{
  description = "Selectrica's development toolchain";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";

  outputs =
    { nixpkgs, ... }:
    let
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "x86_64-darwin"
        "aarch64-darwin"
      ];
      forAllSystems = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});

      # The tools every shell needs, on every system.
      basePackages = pkgs: [
        pkgs.nodejs_24
        pkgs.pnpm
        pkgs.just
        pkgs.uv
        pkgs.gitlint
        pkgs.pre-commit
      ];

      # Podman, for the disposable Multica servers that test-bounds, record-exchanges and test-device start
      # through Testcontainers (adr-006 decision 22). Rootless, so the host supplies newuidmap and an /etc/subuid
      # entry. Podman finds no image policy on a host without /etc/containers, so the shell names one: it accepts
      # any image, as Podman's own default does, and the servers pull only the images test/bounds/server.ts names.
      containerPackages = pkgs: [ pkgs.podman ];
      containerEnv = pkgs: {
        CONTAINERS_POLICY_JSON = "${pkgs.skopeo}/etc/containers/default-policy.json";
      };

      # The opt-in Android shell, Linux x86_64 only. The Android SDK is unfree and
      # comes under the Android Software Development Kit License Agreement: entering
      # this shell accepts it, as README.md states. The default shell never
      # evaluates or fetches any of it.
      androidShell =
        system:
        let
          pkgs = import nixpkgs {
            inherit system;
            config = {
              android_sdk.accept_license = true;
              # Unfree, and scoped to this nixpkgs instance, which builds nothing but this shell.
              allowUnfree = true;
            };
          };

          # Pinned to what the checked-in React Native asks for, in
          # node_modules/react-native/gradle/libs.versions.toml and
          # ReactAndroid/build.gradle.kts. `just android-doctor` checks
          # the build-tools, NDK and CMake there against this SDK; it does not check the
          # Android Gradle plugin defaults below.
          ndkVersion = "27.1.12297006";
          buildToolsVersion = "37.0.0";
          android = pkgs.androidenv.composeAndroidPackages {
            # compileSdk; the emulator image follows it. targetSdk needs no platform.
            platformVersions = [ "37.0" ];
            buildToolsVersions = [
              buildToolsVersion
              # The Android Gradle plugin's default, for library modules such as expo's
              # that do not set their own.
              "36.0.0"
            ];
            includeNDK = true;
            ndkVersions = [ ndkVersion ];
            cmakeVersions = [
              "3.30.5"
              # The Android Gradle plugin's default, for native modules such as
              # react-native-worklets that do not set their own.
              "3.22.1"
            ];
            includeEmulator = true;
            includeSystemImages = true;
            systemImageTypes = [ "google_apis" ];
            abiVersions = [ "x86_64" ];
          };
          sdk = "${android.androidsdk}/libexec/android-sdk";
          jdk = pkgs.jdk17;
        in
        pkgs.mkShell (
          containerEnv pkgs
          // {
          packages = basePackages pkgs ++ [
            android.androidsdk
            jdk
            pkgs.maestro
            # The compiler launcher android-build gives CMake, so native modules reuse objects across worktrees.
            pkgs.ccache
            # Reads the configuration embedded in the APK for `just android-build`.
            pkgs.unzip
            # flock and setsid for `just android-start`.
            pkgs.util-linux
            # glxinfo, which tells whether the emulator would get a hardware renderer.
            pkgs.mesa-demos
          ]
          ++ containerPackages pkgs;

          # The SDK sits read-only in the Nix store. Gradle, the emulator and ADB keep
          # their writable state in the user's own directories (~/.gradle, ~/.android).
          ANDROID_HOME = sdk;
          ANDROID_SDK_ROOT = sdk;
          ANDROID_NDK_ROOT = "${sdk}/ndk/${ndkVersion}";
          JAVA_HOME = jdk.home;
          # Outside NixOS the emulator cannot load the host's GL drivers; `_android-gpu` gives it these.
          ANDROID_GPU_DRIVERS = pkgs.mesa;
          # The aapt2 that Gradle downloads from Maven is linked for a generic Linux and
          # does not run on NixOS; use the SDK's own.
          AAPT2 = "${sdk}/build-tools/${buildToolsVersion}/aapt2";
          GRADLE_OPTS = "-Dorg.gradle.project.android.aapt2FromMavenOverride=${sdk}/build-tools/${buildToolsVersion}/aapt2";
        }
        );
    in
    {
      devShells = forAllSystems (
        pkgs:
        {
          default = pkgs.mkShell { packages = basePackages pkgs; };
          # The servers without the Android tools, on every system; the default shell never fetches Podman.
          servers = pkgs.mkShell ({ packages = basePackages pkgs ++ containerPackages pkgs; } // containerEnv pkgs);
        }
        // nixpkgs.lib.optionalAttrs (pkgs.stdenv.hostPlatform.system == "x86_64-linux") {
          android = androidShell pkgs.stdenv.hostPlatform.system;
        }
      );
    };
}
