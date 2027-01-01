#!/bin/bash
# Turns a computer with Ubuntu Server into a console: it starts straight into RetroStation.
# Run it as your own user, from a terminal. It can be run again after updating RetroStation.
set -euo pipefail

NODE_MAJOR=24
PROJECT=$(cd "$(dirname "$0")/.." && pwd)
SERVICE=/etc/systemd/system/retrostation.service

fail() { echo "$1" >&2; exit 1; }
step() { printf '\n\033[1m%s\033[0m\n' "$1"; }

[ "$(uname -s)" = Linux ] && command -v apt-get >/dev/null || fail 'This is for Ubuntu.'
[ "$(id -u)" -ne 0 ] || fail 'Run it as your own user, without sudo.'
case "$(uname -m)" in
  x86_64) NODE_ARCH=x64 ;;
  aarch64) NODE_ARCH=arm64 ;;
  *) fail "This processor is not supported: $(uname -m)." ;;
esac

step 'Installing what RetroStation needs'
sudo apt-get update -q
sudo DEBIAN_FRONTEND=noninteractive apt-get install -yq --no-install-recommends \
  xserver-xorg-core xserver-xorg-input-libinput xinit x11-xserver-utils openbox picom \
  libgl1 libopengl0 libgl1-mesa-dri libegl1 mesa-vulkan-drivers \
  pipewire pipewire-pulse pipewire-alsa wireplumber alsa-utils \
  libgtk-3-0t64 libnss3 libasound2t64 libgbm1 libxss1 libxtst6 libsecret-1-0 libjack-jackd2-0 \
  python3 python3-dbus plymouth plymouth-label bluez rfkill pciutils curl git ca-certificates xz-utils ubuntu-drivers-common dbus-user-session
# RetroArch is only downloaded by RetroStation for PCs.
if [ "$NODE_ARCH" = arm64 ]; then sudo apt-get install -yq --no-install-recommends retroarch; fi
sudo usermod -aG input,video,render,audio "$USER"

if lspci | grep -iE 'vga|3d|display' | grep -qi nvidia; then
  step 'Installing the NVIDIA driver'
  sudo ubuntu-drivers install
  if command -v prime-select >/dev/null; then sudo prime-select nvidia; fi
fi

step 'Setting up the updates of Ubuntu'
# The graphics driver and the system core are only updated from RetroStation.
sudo tee /etc/apt/apt.conf.d/60retrostation >/dev/null <<'END'
Unattended-Upgrade::Package-Blacklist {
  "nvidia-";
  "libnvidia-";
  "xserver-xorg-video-nvidia-";
  "linux-(image|modules|headers|objects|signatures|generic|firmware)";
};
END
sudo install -D -m 755 "$PROJECT/scripts/startup/system-update.sh" /usr/local/lib/retrostation/system-update.sh
sudo tee /etc/systemd/system/retrostation-system@.service >/dev/null <<'END'
[Unit]
Description=The updates of the system that need a restart (%i)
After=network-online.target

[Service]
Type=oneshot
ExecStart=/usr/local/lib/retrostation/system-update.sh %i
END
sudo tee /etc/polkit-1/rules.d/51-retrostation-updates.rules >/dev/null <<END
polkit.addRule(function (action, subject) {
  if (action.id === 'org.freedesktop.systemd1.manage-units' && subject.user === '$USER' &&
      action.lookup('verb') === 'start' &&
      /^retrostation-system@(look|install)\.service\$/.test(action.lookup('unit')))
    return polkit.Result.YES;
});
END
sudo chmod 644 /etc/polkit-1/rules.d/51-retrostation-updates.rules

if [ "$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)" -lt "$NODE_MAJOR" ]; then
  step "Installing Node $NODE_MAJOR"
  url="https://nodejs.org/dist/latest-v$NODE_MAJOR.x"
  dir=$(mktemp -d)
  curl -fsSL "$url/SHASUMS256.txt" -o "$dir/sums"
  file=$(grep -o "node-v.*-linux-$NODE_ARCH.tar.xz" "$dir/sums")
  curl -fSL --progress-bar "$url/$file" -o "$dir/$file"
  (cd "$dir" && grep " $file\$" sums | sha256sum -c -)
  sudo tar -xJf "$dir/$file" -C /usr/local --strip-components=1 --no-same-owner \
    --exclude='*/CHANGELOG.md' --exclude='*/README.md' --exclude='*/LICENSE'
  rm -r "$dir"
  hash -r
fi

step 'Building RetroStation'
cd "$PROJECT"
npm ci --no-fund --no-audit
node node_modules/electron/install.js
npm run build

step 'Setting up Bluetooth for gamepads'
bluetooth=/etc/bluetooth/main.conf
# How long to listen for gamepads while the computer sleeps, the same as when it is awake: 30 of
# every 60 ms. In units of 0.625 ms.
if [ -e "$bluetooth" ] && ! grep -q '^ScanWindowSuspend' "$bluetooth"; then
  sudo sed -i '/^\[LE\]/a ScanIntervalSuspend = 96\nScanWindowSuspend = 48' "$bluetooth"
  sudo systemctl restart bluetooth
fi
# Lets RetroStation tell the Bluetooth controllers of Xbox how long to rumble.
sudo tee /etc/udev/rules.d/70-retrostation-gamepads.rules >/dev/null <<'END'
KERNEL=="hidraw*", KERNELS=="0005:045E:*", GROUP="input", MODE="0660"
END
sudo udevadm control --reload

# The driver of Xbox controllers has to be there before one connects.
echo hid_microsoft | sudo tee /etc/modules-load.d/retrostation-gamepads.conf >/dev/null

step 'Setting up the network'
# NetworkManager takes over when the computer restarts, so that the connection is not lost now.
if ! systemctl is-active --quiet NetworkManager; then
  sudo systemctl mask --runtime NetworkManager.service 2>/dev/null
fi
sudo DEBIAN_FRONTEND=noninteractive apt-get install -yq --no-install-recommends \
  network-manager network-manager-config-connectivity-ubuntu wpasupplicant
sudo systemctl unmask --runtime NetworkManager.service 2>/dev/null
sudo systemctl enable NetworkManager.service
printf 'network:\n  version: 2\n  renderer: NetworkManager\n' |
  sudo tee /etc/netplan/90-retrostation.yaml >/dev/null
sudo chmod 600 /etc/netplan/90-retrostation.yaml
sudo systemctl disable systemd-networkd.service systemd-networkd.socket 2>/dev/null || true
sudo tee /etc/polkit-1/rules.d/50-retrostation.rules >/dev/null <<END
polkit.addRule(function (action, subject) {
  if (action.id.indexOf('org.freedesktop.NetworkManager.') === 0 && subject.user === '$USER')
    return polkit.Result.YES;
});
END
sudo chmod 644 /etc/polkit-1/rules.d/50-retrostation.rules

step 'Sharing the folders of the games and the BIOS'
sudo DEBIAN_FRONTEND=noninteractive apt-get install -yq --no-install-recommends samba avahi-daemon wsdd-server
mkdir -p "$PROJECT/roms" "$PROJECT/bios"
samba=/etc/samba/smb.conf
if [ -e "$samba" ] && [ ! -e "$samba.before" ]; then sudo cp -p "$samba" "$samba.before"; fi
# Without a password, but only for the network at home, and only for these folders.
sudo tee "$samba" >/dev/null <<END
[global]
server role = standalone server
server string = RetroStation
netbios name = RETROSTATION
map to guest = Bad User
hosts allow = 127. 10. 172.16.0.0/255.240.0.0 192.168. 169.254. ::1 fe80::/10 fc00::/7
hosts deny = ALL
load printers = no
printing = bsd
printcap name = /dev/null
disable spoolss = yes
vfs objects = catia fruit streams_xattr
fruit:metadata = stream
fruit:delete_empty_adfiles = yes
fruit:veto_appledouble = no

[Games]
path = $PROJECT/roms
guest ok = yes
guest only = yes
read only = no
force user = $USER
create mask = 0644
directory mask = 0755

[BIOS]
path = $PROJECT/bios
guest ok = yes
guest only = yes
read only = no
force user = $USER
create mask = 0644
directory mask = 0755
END
sudo tee /etc/avahi/services/retrostation.service >/dev/null <<END
<?xml version="1.0" standalone="no"?>
<!DOCTYPE service-group SYSTEM "avahi-service.dtd">
<service-group>
  <name>RetroStation</name>
  <service><type>_smb._tcp</type><port>445</port></service>
</service-group>
END
echo 'WSDD_PARAMS="--hostname RetroStation"' | sudo tee /etc/wsdd-server/defaults >/dev/null
sudo systemctl disable --now nmbd 2>/dev/null || true
sudo systemctl enable --now smbd avahi-daemon wsdd-server
sudo systemctl restart smbd avahi-daemon wsdd-server

step 'Making it start by itself'
if [ -d /etc/apparmor.d ]; then
  sudo tee /etc/apparmor.d/retrostation >/dev/null <<END
abi <abi/4.0>,
include <tunables/global>
profile retrostation "$PROJECT/node_modules/electron/dist/electron" flags=(unconfined) {
  userns,
}
END
  if command -v apparmor_parser >/dev/null; then
    sudo apparmor_parser -r /etc/apparmor.d/retrostation || echo 'It will be loaded after restarting.'
  fi
fi
# The screen starts long before the rest, so that there is something to see meanwhile.
# Ubuntu empties these folders when it starts, and by then the screen is already using them.
printf 'd /tmp/.%s-unix 1777 root root 10d\n' X11 ICE XIM font | sudo tee /etc/tmpfiles.d/x11.conf >/dev/null
sudo install -D -m 755 scripts/startup/screen.sh /usr/local/lib/retrostation/screen.sh
sudo install -m 755 scripts/startup/tv-gone.sh /usr/local/lib/retrostation/tv-gone.sh
sudo tee /etc/systemd/system/retrostation-screen.service >/dev/null <<END
[Unit]
Description=The screen of RetroStation
DefaultDependencies=no
After=plymouth-start.service tmp.mount systemd-udev-trigger.service systemd-remount-fs.service
Conflicts=getty@tty1.service shutdown.target
Before=shutdown.target

[Service]
ExecStartPre=-/bin/sh -c 'plymouth update --status=retrostation-leaving && sleep 0.3'
ExecStartPre=-/usr/bin/plymouth deactivate
ExecStart=/usr/local/lib/retrostation/screen.sh
Environment=DISPLAY=:0
ExecStartPost=/bin/bash -c 'for i in {1..200}; do xhost +si:localuser:$USER && exit; sleep 0.05; done; exit 1'
# Without this, the TV shows a white screen for a moment.
ExecStop=-/usr/sbin/runuser -u $USER -- /bin/bash "$PROJECT/scripts/console-screen.sh" --off
ExecStop=-/usr/local/lib/retrostation/tv-gone.sh
Restart=always
RestartSec=1

[Install]
WantedBy=sysinit.target
END
sudo tee /etc/systemd/system/retrostation-start.service >/dev/null <<END
[Unit]
Description=The spinner of RetroStation
DefaultDependencies=no
After=retrostation-screen.service
Requires=retrostation-screen.service
Conflicts=shutdown.target
Before=shutdown.target

[Service]
User=$USER
Environment=DISPLAY=:0
RuntimeDirectory=retrostation
ExecStart=/bin/bash "$PROJECT/scripts/startup/start.sh"
Nice=-10

[Install]
WantedBy=sysinit.target
END
sudo tee "$SERVICE" >/dev/null <<END
[Unit]
Description=RetroStation
After=retrostation-screen.service retrostation-start.service systemd-user-sessions.service sound.target
Wants=retrostation-screen.service

[Service]
User=$USER
PAMName=login
WorkingDirectory=$PROJECT
Environment=DISPLAY=:0 XDG_SEAT=seat0 XDG_VTNR=1 XDG_SESSION_TYPE=x11 XDG_SESSION_CLASS=user
ExecStart=/bin/bash "$PROJECT/scripts/console-session.sh"
Restart=always
RestartSec=2

[Install]
WantedBy=multi-user.target
END
chmod +x "$PROJECT/scripts/console-session.sh"
sudo install -D -m 755 scripts/startup/full-speed.sh /usr/local/lib/retrostation/full-speed.sh
sudo tee /etc/systemd/system/retrostation-fast.service >/dev/null <<'END'
[Unit]
Description=The full speed of the processor during a game
BindsTo=retrostation.service
After=retrostation.service

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/local/lib/retrostation/full-speed.sh on
ExecStop=/usr/local/lib/retrostation/full-speed.sh off
END
sudo tee /etc/polkit-1/rules.d/52-retrostation-speed.rules >/dev/null <<END
polkit.addRule(function (action, subject) {
  if (action.id === 'org.freedesktop.systemd1.manage-units' && subject.user === '$USER' &&
      /^(start|stop)\$/.test(action.lookup('verb')) &&
      action.lookup('unit') === 'retrostation-fast.service')
    return polkit.Result.YES;
});
END
sudo chmod 644 /etc/polkit-1/rules.d/52-retrostation-speed.rules
# Automatic updates restart the services they affect, which would close a game.
sudo install -d /etc/needrestart/conf.d
echo '$nrconf{override_rc}{qr(^retrostation)} = 0;' | sudo tee /etc/needrestart/conf.d/retrostation.conf >/dev/null
# In a light sleep, the Bluetooth keeps listening, so a gamepad can wake the computer.
sudo install -D -m 755 scripts/startup/sleep.sh /usr/lib/systemd/system-sleep/retrostation
sudo install -d /etc/systemd/sleep.conf.d
printf '[Sleep]\nMemorySleepMode=s2idle deep\n' | sudo tee /etc/systemd/sleep.conf.d/retrostation.conf >/dev/null
sudo systemctl daemon-reload
sudo systemctl enable retrostation-screen.service retrostation-start.service retrostation.service
# Ubuntu waits up to two minutes for the network before it opens anything.
sudo systemctl mask systemd-networkd-wait-online.service NetworkManager-wait-online.service

step 'Setting up the startup screen'
theme=/usr/share/plymouth/themes/retrostation
sudo install -d "$theme" /etc/plymouth /etc/systemd/system/plymouth-quit.service.d
sudo install -m 644 scripts/startup/retrostation.{plymouth,script} "$theme"
sudo python3 scripts/startup/pictures.py "$theme"
printf '[Daemon]\nTheme=retrostation\nThemeDir=/usr/share/plymouth/themes\nShowDelay=0\n' |
  sudo tee /etc/plymouth/plymouthd.conf >/dev/null
sudo tee /etc/systemd/system/plymouth-quit.service.d/retrostation.conf >/dev/null <<END
[Unit]
After=retrostation-start.service

[Service]
ExecStart=
ExecStart=-/usr/bin/plymouth quit --retain-splash
END
sudo systemctl mask plymouth-poweroff.service plymouth-reboot.service plymouth-halt.service
if [ -d /usr/lib/dracut/modules.d ]; then
  sudo install -D -m 755 scripts/startup/module-setup.sh /usr/lib/dracut/modules.d/90retrostation/module-setup.sh
  echo 'add_dracutmodules+=" retrostation "' | sudo tee /etc/dracut.conf.d/retrostation.conf >/dev/null
fi
sudo update-initramfs -u
# Some boards, such as the Raspberry Pi, start without GRUB.
if command -v update-grub >/dev/null; then
  sudo install -d /etc/default/grub.d
  echo 'GRUB_CMDLINE_LINUX_DEFAULT="$GRUB_CMDLINE_LINUX_DEFAULT quiet splash loglevel=3 vt.global_cursor_default=0"' |
    sudo tee /etc/default/grub.d/retrostation.cfg >/dev/null
  sudo update-grub
fi

step 'Done'
[ -n "${INSTALLING:-}" ] || echo 'Restart the computer with "sudo reboot" and it will open RetroStation.'
echo 'For a terminal, press Ctrl+Alt+F2. To go back to a normal start:'
echo '  sudo systemctl disable --now retrostation retrostation-start retrostation-screen'
