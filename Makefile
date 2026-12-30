# Makefile for node-red-contrib-tak
#
# Source:: https://github.com/snstac/node-red-contrib-tak
# Author:: Greg Albrecht <oss@undef.net>
# Copyright:: Copyright Sensors & Signals LLC https://www.snstac.com/
# License:: Apache License, Version 2.0
#

.DEFAULT_GOAL := all


all: install

install:
	npm install -g .

publish:
	npm publish

.PHONY: lint jshint eslint jslint
lint jshint eslint jslint:
	npm run $@

prettier:
	npx prettier --write .

mkdocs:
	pip install -r docs/requirements.txt
	mkdocs serve
