# RetroStation

A launcher for retro games with one row per console, made for a gamepad and a TV. It looks through your ROM folder, works out what each file is, gets its art and description from the [LaunchBox Games Database](https://gamesdb.launchbox-app.com), and opens it in an emulator.

![The start screen, with a row of games for each console](docs/home.jpg)

## Run it

It runs on macOS, Linux and Windows, though it hasn't been tested on a Windows PC yet. You need [Node](https://nodejs.org) 24, and on a Mac, the Xcode command line tools (`xcode-select --install`).

```sh
npm install
npm start
```

Copy your games into the `roms` folder, in any subfolders you like, zipped or not. Other archives, like `.7z`, have to be unpacked first. That's all: RetroStation downloads the rest the first time it needs it, which is a database of games, their art, [RetroArch](https://www.retroarch.com) if you don't have it, and the emulator of each console.

Games you add, rename or delete while RetroStation is open show up by themselves a few seconds later, or when you come back if you are playing.

| Console              | Files                           |
| -------------------- | ------------------------------- |
| Atari 2600           | `.a26`                          |
| Nintendo             | `.nes`                          |
| Sega Master System   | `.sms`                          |
| Game Boy             | `.gb`                           |
| Sega Genesis         | `.md`, `.gen`                   |
| Super Nintendo       | `.sfc`, `.smc`                  |
| Sega Game Gear       | `.gg`                           |
| Sega CD              | `.cue` + `.bin`, `.chd`         |
| Sega 32X             | `.32x`                          |
| Sega Saturn          | `.cue` + `.bin`, `.chd`         |
| Nintendo Virtual Boy | `.vb`                           |
| Sony PlayStation     | `.cue` + `.bin`, `.chd`         |
| Nintendo 64          | `.z64`, `.n64`, `.v64`          |
| Game Boy Color       | `.gbc`                          |
| Sega Dreamcast       | `.gdi`, `.cdi`, `.chd`          |
| Sony PlayStation 2   | `.iso`, `.cue` + `.bin`, `.chd` |
| Game Boy Advance     | `.gba`                          |
| Nintendo GameCube    | `.iso`, `.gcm`, `.rvz`          |
| Nintendo DS          | `.nds`                          |
| Sony PSP             | `.iso`, `.cso`, `.chd`          |
| Nintendo Wii         | `.iso`, `.wbfs`, `.rvz`         |
| Nintendo 3DS         | `.3ds`, `.cci`, `.cxi`          |

Name the discs of a game the same except for the number: `Game (USA) (Disc 1).chd`, `Game (USA) (Disc 2).chd`. `.chd` files take less space than `.cue` + `.bin`. Some consoles need their BIOS, and others work better with it: copy it to the `bios` folder with any name, and RetroStation knows which console it is from. The PlayStation 2, the Sega CD and the Saturn don't work without it, and the last two need the one from the region of each game. Nintendo 3DS games have to be decrypted.

Your saved games, the art and the emulators are in `data`. To move to another computer, copy the folder without `node_modules`, `dist`, `data/emulators` and `data/discs`, and run `npm install` there.

Each player can keep their saved games in their own Google Drive. RetroStation offers it to each new player, and it is also in the menu under the picture, as Cloud saves. It is accepted on a phone. The saves sync after each game, so they can go on in another RetroStation. If a game was played on two of them without syncing, each one keeps its own save and that game stops syncing, with a red mark in the list. Open it there to replace the save with the one in the cloud. The moments saved from the pause menu stay on each computer.

`npm start -- --windowed` opens it in a window, and `npm run demo` shows it with every game in the database. On a Mac, `npm run install-mac` puts it in your Applications; run it again after moving the folder or updating.

## Turn a computer into a console

Install [Ubuntu Server](https://ubuntu.com/download/server) 26.04 on it, log in and run:

```sh
curl -fsSL https://raw.githubusercontent.com/fapoli/retrostation/main/install.sh | bash
```

It asks for your password, installs everything and restarts straight into RetroStation, which is in the `retrostation` folder of your user. Run it again to repair a console or to set up what a new version needs: the games and the saves stay.

- **Adding games:** RetroStation shows up in the network, in Finder and in Windows, with two folders: Games and BIOS. Until there are games, the console explains it on the screen and doesn't go to sleep. It has no password, so anyone at home can add or delete files.
- **Gamepads:** when none is on, RetroStation asks for one. One that stayed on comes back by itself after a restart. Hold its pair button until its light blinks fast, or plug in a cable. One that was used with something else comes back the same way. A game pauses if its gamepad turns off. For a second one, turn the first off, pair the other, and turn the first on again.
- **Wi-Fi:** the first time, RetroStation asks for it, unless there is a cable. It can be left for later. To change it later, use the icon next to the time.
- **Headphones:** plug them in, with a cable or with a USB adapter, and the sound moves to them. Their volume is in the icon at the top of the screen, also in the pause menu. Unplug them and the sound goes back to the TV. Bluetooth ones don't work yet.
- **Sleep:** the picture dims after a minute without touching anything and the computer sleeps after 5, but never while you play. The Xbox button or the power button wakes it.
- **Updates:** the menu under your picture shows Update available when there is a new version of RetroStation, or updates of Ubuntu that need a restart, like the graphics driver. RetroStation only updates itself if its folder comes from `git clone`. Other security updates of Ubuntu install by themselves.
- **No picture at 4K on a Samsung TV:** turn on Input Signal Plus for that input, in Connection, External Device Manager.

## Controls

| Action             | Keyboard            | Gamepad                      |
| ------------------ | ------------------- | ---------------------------- |
| Move               | Arrows              | D-pad or left stick          |
| Skip ahead or back | Page Up / Page Down | L1 / R1                      |
| Open               | Enter               | A                            |
| Go back            | Esc                 | B                            |
| Go to search       | Tab or /            | Y                            |
| Change player      | P                   | Xbox or PS button, or Select |
| Look for new games | R                   |                              |
| Sound on or off    | M                   |                              |
| Quit               | Cmd+Q / Ctrl+Q      |                              |

Each player has a name, an avatar and their own saved games. Up to five can play, and the menu under your picture edits or deletes a profile. Deleting one also deletes its saved games and memory cards, for good.

While playing:

| Action          | Keyboard       | Gamepad           |
| --------------- | -------------- | ----------------- |
| Pause menu      | Esc            | Xbox or PS button |
| Leave the game  | Cmd+Q / Alt+F4 |                   |
| Save a snapshot | F2             |                   |
| Load it         | F4             |                   |
| RetroArch menu  | F1             |                   |

From the pause menu you can save or load a snapshot, change the disc, restart or leave. Picture turns the lines of an old TV on or off for all the games of that console, and draws GameCube, Wii, PlayStation, PlayStation 2, Dreamcast and Nintendo 64 games at three or four times their resolution. Saving says in the corner when it is done. The last game you left opens where you left it, until you open another one. When RetroStation is not on a console of its own, it opens with Select + Y.

Games start from the beginning, like on the console, and keep what you save inside them. A snapshot is the exact moment you are in, and each game keeps the last one you saved.

On an Xbox controller, Select is View and Start is Menu.

The Nintendo DS and 3DS show both screens at once. The right stick moves the pointer on the touch screen, and pressing it touches.

## Settings

The first start creates `data/config.json`:

- `romsDirs`: more folders with games, besides `roms`.
- `tvEffect`: `false` starts without the lines and the glow of an old TV, on the consoles where it was not chosen in the pause menu. Handhelds never have them.
- `dimAfter` and `sleepAfter`: the minutes before a console dims the picture and goes to sleep. With `0` it never does.
- `commands`: replaces the command that opens a console's games. `{retroarch}`, `{settings}`, `{tv}`, `{core:NAME}` and `{rom}` are filled in.

```json
{ "commands": { "snes": ["snes9x-gtk", "{rom}"] } }
```

## How it works

- `src/main` finds and identifies the games, downloads their art and the emulators, and opens them in RetroArch, or in PCSX2 for the PlayStation 2 on a console.
- `src/renderer` is the interface, in React.
- `resources` has the No-Intro names that ROMs are identified with, and the RetroArch settings of each system.
- `scripts/startup` is what a console shows while it starts, and what it does when it sleeps.
- `native/retroarch-window.m` is loaded into RetroArch on macOS, so that games open over RetroStation.

To add a console, add an entry to `src/main/systems.ts`, its logo to `assets/consoles`, a photo named after its id to `assets/consoles/photos`, and its name to `scripts/update-names.mjs`, then run `node scripts/update-names.mjs`.

## Development

```sh
npm test
npm run typecheck
npm run lint
npm run format
```

Electron's developer tools are off. To use them, remove `devTools: false` from `src/main/main.ts`.

## License

[GPL 3.0 or later](LICENSE).

The names in `resources/` come from [libretro-database](https://github.com/libretro/libretro-database), under CC BY-SA 4.0. The TV effect is EasyMode's CRT shader with halation, from [slang-shaders](https://github.com/libretro/slang-shaders), under the GPL. RetroArch, on Windows and Linux, and zipped discs are unpacked with [7z-wasm](https://github.com/use-strict/7z-wasm), under the LGPL with the unRAR restriction. The font is D-DIN by Datto, with the weights of D-DIN-PRO by CyberFei, under the [SIL Open Font License](src/renderer/fonts/OFL.txt). The console logos come from [Wikimedia Commons](https://commons.wikimedia.org) and are trademarks of their owners. The photos of the consoles are by [Evan-Amos](https://commons.wikimedia.org/wiki/User:Evan-Amos), also from there, in the public domain, except the Super Nintendo and Dreamcast ones, under CC BY-SA 3.0; they are resized, and the Nintendo and Nintendo 3DS ones have their background removed. The PlayStation logo joins two pictures. The descriptions and art of the games come from the [LaunchBox Games Database](https://gamesdb.launchbox-app.com), are downloaded by each user, and belong to their owners, as does the art in the screenshots. The avatars come from the [Super Smash Bros. Ultimate site](https://www.smashbros.com), are also downloaded by each user, and belong to Nintendo and the owners of each character. RetroStation has no connection with LaunchBox or Nintendo, and comes with no games.
