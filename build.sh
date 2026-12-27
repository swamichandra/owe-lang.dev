#!/bin/sh
# Copyright 2026 Swami Chandrasekaran
# SPDX-License-Identifier: Apache-2.0
# Author: Swami Chandrasekaran
#
# Builds the web site into the folder _site: the home page, the manual, the picture of where Owe fits and the playground.
# Every link between them is relative, so the site works at any address. Run it from anywhere. Needs Go and Python 3.
set -e
cd "$(dirname "$0")/.."
sh site/play/build.sh > /dev/null
rm -rf _site && mkdir -p _site/play _site/licenses
cp site/index.html site/manual.html site/architecture.html site/owe-film.mp4 site/owe-film.jpg _site/
cp site/play/index.html site/play/owe.wasm site/play/wasm_exec.js site/play/examples.js _site/play/
# The playground contains the Go runtime, so the site carries Go's license beside Owe's.
cp LICENSE NOTICE _site/
cp "$(go env GOROOT)/LICENSE" _site/licenses/go-LICENSE.txt
ls -la _site _site/play
