# Pennylope: `make install` builds everything and installs the app; `make` just builds the binary.
.PHONY: build web install dev check test clean

build: web
	go build -o pennylope .

# The browser app: TypeScript in web/src, built into web/static (which the binary embeds).
web: web/node_modules
	cd web && npm run build

web/node_modules: web/package.json web/package-lock.json
	cd web && npm install --no-audit --no-fund
	touch web/node_modules

install: build
	./pennylope install

# Development: rebuilds the app on every save and serves it from disk, so a browser reload shows changes.
# Pass server flags with ARGS, e.g. make dev ARGS="-http 127.0.0.1:8090 -https ''" while the installed app is running.
dev: web
	(cd web && exec npm run watch) & W=$$!; trap "kill $$W" EXIT INT TERM; PENNYLOPE_STATIC=$(CURDIR)/web/static go run . serve $(ARGS)

check: web/node_modules
	cd web && npm run check
	go vet ./...

test: web/node_modules
	cd web && npm test
	go test ./...

clean:
	rm -f pennylope
