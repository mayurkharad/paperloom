#!/usr/bin/env bash
# Runs on an emulator started by .github/workflows/android.yml: installs the app, runs its tests, takes pictures.
# Use: android-try.sh full|old|cold|quiet <folder with the apk files>
set -u
kind=$1 apks=$2 app=io.github.mayurkharad.paperloom
mkdir -p shots
adb shell input keyevent 82
adb shell settings put system accelerometer_rotation 0
# the emulator's own home screen is slow at times, and its warning would cover the app
adb shell settings put global hide_error_dialogs 1
# Android looks at that setting again when something like the theme changes
adb shell cmd uimode night yes; adb shell cmd uimode night no
failed=0
note() { echo "::error title=$1::$2"; failed=1; }
# without the warnings, a freeze of Paperloom itself has to be looked for
frozen() { if adb logcat -d -s ActivityManager:E | grep "ANR in $app"; then note "$1" "Paperloom stopped responding"; fi; }

# where the screen's thread was when it did not answer, see Watch.kt
stuck() { adb logcat -d -s Paperloom | grep -E "stuck for|  in " | cut -c1-220 | head -"$1"; }

# a phone that has just been switched on is busy with itself for a while
settle() {
  for _ in $(seq 24); do
    load=$(adb shell cat /proc/loadavg | cut -d' ' -f1)
    awk "BEGIN{exit !($load < 1.5)}" && break
    sleep 5
  done
  echo "load before the tests: $load"
}

# only the first start, a few times over, on a phone that is still busy (cold) or no longer (quiet)
if [ "$kind" = cold ] || [ "$kind" = quiet ]; then
  [ "$kind" = quiet ] && settle
  adb install -r -g "$apks/debug.apk" && adb install -r -g "$apks/test.apk" || exit 1
  for n in 1 2 3 4 5; do
    echo "--- start $n, load $(adb shell cat /proc/loadavg)"
    adb logcat -c
    timeout 120 adb shell am instrument -w -r -e class "$app.ScreenTest#aSharedPictureOpensImageToPdf" "$app.test/androidx.test.runner.AndroidJUnitRunner" > part.txt 2>&1
    grep -qE "^OK \(" part.txt && echo "start $n: fine" || { note "start $n" "$(grep -m1 longMsg part.txt || tail -1 part.txt)"; adb logcat -d | grep -E "ActivityManager|ActivityTaskManager|InputDispatcher|WindowManager|Choreographer|paperloom" | tail -60 | cut -c1-260; }
    grep -m3 -E "stack=|still not true" part.txt | cut -c1-500
    stuck 200 | grep -A1 "stuck for"
    adb shell pm clear "$app"
  done
  exit $failed
fi

if [ "$kind" = full ]; then
  settle
  adb install -r -g "$apks/debug.apk" && adb install -r -g "$apks/test.apk" || note install "the app could not be installed"
  adb logcat -c
  # one group after the other, so that a crash in one does not hide the results of the other
  for group in ScreenTest ToolsTest; do
    timeout 900 adb shell am instrument -w -r -e class "$app.$group" "$app.test/androidx.test.runner.AndroidJUnitRunner" > part.txt 2>&1
    grep -qE "^OK \(" part.txt || { failed=1; echo "$group did not finish well"; tail -5 part.txt; }
    cat part.txt >> result.txt
  done
  adb logcat -d -s Paperloom chromium AndroidRuntime cr_AwContents MonitoringInstr TestRunner ActivityManager:E | grep -vE "TestRunner: (started|finished|.at )|E chromium: #|runtime_features|variations_seed|Cannot load system font" > log.txt
  adb pull "/sdcard/Android/data/$app/files/shots/." shots/ || true
  python3 scripts/android-result.py result.txt || failed=1
  echo "--- longest pauses"; stuck 9999 | grep "stuck for" | sort -t' ' -k1,2 | awk '{print $(NF-1)}' | sort -rn | head -8 | tr '\n' ' '; echo
  frozen tests
  if [ $failed = 1 ]; then echo "--- not answering"; stuck 200; echo "--- log"; tail -120 log.txt | cut -c1-400; fi
  adb uninstall "$app.test"; adb uninstall "$app"
fi

# the app as people get it: shrunk, and signed so that it can be installed
adb install -r "$apks/paperloom.apk" || note install "the finished app could not be installed"
adb logcat -c
adb shell am start -W -n "$app/.MainActivity"
want=$([ "$kind" = old ] && echo "One update is needed" || echo "Merge PDF")
for _ in $(seq 40); do
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1
  adb shell cat /sdcard/ui.xml > ui.xml
  grep -q "$want" ui.xml && break
  sleep 2
done
grep -q "$want" ui.xml || note "finished app" "“$want” did not appear"
frozen "finished app"
adb exec-out screencap -p > "shots/7-finished-$kind.png"
if adb logcat -d -s AndroidRuntime:E | grep "$app"; then note "finished app" "it crashed"; adb logcat -d -s AndroidRuntime:E | tail -40; fi
exit $failed
