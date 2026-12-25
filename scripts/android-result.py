"""Turns the raw output of Android's test runner into a short list, and failures into notes on the GitHub page."""
import re
import sys

name = cls = stack = ""
bad = good = 0
for line in open(sys.argv[1], encoding="utf-8", errors="replace"):
    line = line.rstrip("\n")
    if m := re.match(r"INSTRUMENTATION_STATUS: class=(.*)", line):
        cls = m[1].split(".")[-1]
    elif m := re.match(r"INSTRUMENTATION_STATUS: test=(.*)", line):
        name = m[1]
    elif m := re.match(r"INSTRUMENTATION_STATUS: stack=(.*)", line):
        stack = m[1]
    elif m := re.match(r"INSTRUMENTATION_STATUS_CODE: (-?\d+)", line):
        if m[1] == "0":
            good += 1
            print(f"ok    {cls}.{name}")
        elif m[1] in ("-1", "-2"):
            bad += 1
            print(f"FAIL  {cls}.{name}")
            print(f"::error title={cls}.{name}::{stack[:600]}")
        stack = ""
    elif "INSTRUMENTATION_RESULT: shortMsg" in line or "INSTRUMENTATION_FAILED" in line:
        bad += 1
        print(f"::error title=tests::{line}")
print(f"{good} passed, {bad} failed")
sys.exit(1 if bad or not good else 0)
