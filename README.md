<div align="center">

<img src="docs/assets/logo-rounded.svg" alt="Multica Mobile" width="80" />

# Multica Mobile

**A mobile client for [Multica](https://github.com/multica-ai/multica), the AI agent work-management platform.**

[Explore the docs](docs/README.md) · [Report Bug](https://github.com/LNSD/selectrica/issues/new?labels=bug) · [Request Feature](https://github.com/LNSD/selectrica/issues/new?labels=enhancement)

</div>

Selectrica (the project's codename) is an Expo app, written in TypeScript with React Native and React Navigation. It talks to a
Multica server over the same HTTP API the `multica` CLI uses, through a client written with
[Effect](https://effect.website).

selectrica is an independent client built on Multica. It is not affiliated with or endorsed by Index Labs.
Upstream project: [multica-ai/multica](https://github.com/multica-ai/multica).

> [!NOTE]
> Selectrica is at the design stage: the app is a runnable skeleton with no features yet. The requirements and
> the decisions it is built to are recorded in [`docs/arch/`](docs/arch/) as they are made.

## Development

The toolchain (Node.js, [pnpm](https://pnpm.io), [just](https://just.systems) and the commit and docs
checkers) comes from the Nix flake in `flake.nix`. Install [Nix](https://nixos.org/download) with flakes
enabled, then enter the dev shell with `nix develop`, or let [direnv](https://direnv.net) load it from
`.envrc`. In the shell, `just --list` shows the recipes:

```bash
just install   # install the dependencies
just check     # type-check
just lint      # lint
just test      # run the tests
pnpm start     # start the Expo dev server
```

### Android

Building or running the Android app takes a second, opt-in shell, on Linux x86_64 only:
`nix develop .#android`. It adds JDK 17, the Android SDK (platform, build tools, NDK, CMake, emulator and an
x86_64 system image, at the versions the checked-in React Native asks for) and the
[Maestro](https://maestro.dev) CLI. No host Java, SDK or Android Studio is needed, and the default shell
fetches none of it.

The Android SDK is unfree software under the
[Android Software Development Kit License Agreement](https://developer.android.com/studio/terms). Entering
the Android shell accepts that agreement on your behalf, through `android_sdk.accept_license` in `flake.nix`;
do not enter it if you do not accept it. The SDK stays read-only in the Nix store; Gradle, ADB and the emulator
keep their state in `~/.gradle` and `~/.android`.

The commands that diagnose the toolchain, start a target, build, install, run journeys and time launches are
agent skills in `.agents/skills/`, which a person can read as well: `android-target`, `android-build`,
`android-test`, `android-profile`, and `android-loop`, which runs them all in one command. Start with the
`android-target` skill.

### Releases

A release is numbered by its Git tag and nowhere else: tag the commit, then build it. No file holds the version, so
there is none to edit first.

```bash
git tag -a v0.0.1 -m v0.0.1                    # v and a semantic version; any other tag is ignored
nix develop .#android -c just android-build    # from a clean checkout of the tagged commit
```

That build calls itself `v0.0.1` to Android, under "About this app" and to the server. Any other build names the
release tag behind it, the commits since and its own commit, as in `v0.0.1-3-gfd2a68d`, and ends in `-dirty` when a
tracked file had uncommitted changes. With no release tag behind it, it is `v0.0.0-gfd2a68d`. `just app-version`
prints what a build of this checkout would be called.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request. Pull requests opened by autonomous
agents are closed without review.

## License

<sup>
Licensed under either of <a href="LICENSE-APACHE">Apache License, Version 2.0</a>
or <a href="LICENSE-MIT">MIT License</a>, at your option.
</sup>

<sup>
The logos in <a href="assets/images/tools/README.md">assets/images/tools</a> are third-party assets, copied from
Multica, and are not covered by these licences. They belong to their owners.
</sup>

<br>

<sub>
Unless you explicitly state otherwise, any contribution intentionally submitted
for inclusion in this project, as defined in the Apache-2.0 license, shall be
dual-licensed as above, without any additional terms or conditions.
</sub>
