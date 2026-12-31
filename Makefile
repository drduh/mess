# https://github.com/drduh/mess/blob/main/Makefile
ROOT         = mess

ARG          =
PKG          = ./...
SRC          = cmd/$(ROOT)/main.go

GOCMD       ?= go
GOLINT      ?= golangci-lint
GOLINTARG    =
GOSEC       ?= gosec
GOSTATIC    ?= staticcheck

BINARY_NAME := $(ROOT)
VERSION     := $(shell date +%Y.%m.%d)
PLATFORM    := arm64-darwin
RELEASE_DIR := release
TARGET      := $(RELEASE_DIR)/$(BINARY_NAME)-$(VERSION)-$(PLATFORM)

TESTCMD      = $(GOCMD) test -trimpath
TESTCOVER    = testCoverage
CMD_COVER    = $(TESTCMD) -coverprofile=$(TESTCOVER) $(PKG)

ARG_TEST    ?=
TESTTIME    ?= 1m

PORT        ?= 8000

all: fmt run

prep:
	@mkdir -p $(RELEASE_DIR)

build: prep
	@GOOS=darwin GOARCH=arm64 $(GOCMD) build -o $(TARGET) $(SRC)

server:  ARG += -serve 127.0.0.1:$(PORT)
version: ARG += -version

run server version: build
	@./$(TARGET) $(ARG) \
		-dir /var/log/$(ROOT) \
		-pattern "$(ROOT)-v1-*.log"

clean:
	@rm -rf -- "$(RELEASE_DIR)"

WARN         = tput setaf 3 ; printf "%s\n" "${1}" ; tput sgr0
RUN_IF_FOUND = if command -v $(1) >/dev/null 2>&1 ; \
	then $(1) $(2) ; else \
	$(call WARN,skipping '$@': '$(1)' not found); fi

lint-verbose: GOLINTARG = --verbose

lint lint-verbose:
	@printf "linting ... "
	@$(call RUN_IF_FOUND,$(GOLINT),run $(GOLINTARG) $(PKG))

sec:
	@$(call RUN_IF_FOUND,$(GOSEC),$(PKG))

static:
	@$(call RUN_IF_FOUND,$(GOSTATIC),$(PKG))

fmt:
	@$(GOCMD) fmt $(PKG)

test-race:    ARG_TEST = -race
test-short:   ARG_TEST = -short
test-verbose: ARG_TEST = -v

test test-race test-short test-verbose:
	@$(TESTCMD) $(ARG_TEST) -timeout=$(TESTTIME) $(PKG)

cover: test-cover
	@$(GOCMD) tool cover -html="$(TESTCOVER)" -o "$(TESTCOVER).html"
	@printf "total test coverage: %s" "$$($(GOCMD) tool cover -func="$(TESTCOVER)" | \
		awk '/^total:/{print $$3}')"
	@printf " - see %s\n" "$(TESTCOVER).html"

test-cover:
	@$(CMD_COVER)

view-cover: cover
	@open "$(TESTCOVER).html"

demo:
	@$(GOCMD) run $(SRC) -dir example -serve 127.0.0.1:$(PORT)

b: build
c: clean
cealn: clean
celan: clean
clena: clean
coen: coverage
coveage: coverage
coverae: coverage
coverage: cover
example: demo
r: run
serve: server
tes: test
