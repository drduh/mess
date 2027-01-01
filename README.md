# mess: macOS Endpoint Security Signals

Observe and investigate activity on your Mac, locally and privately.

- **No third-party privilege** - Uses Apple's kernel-level security framework.
- **Fully local** - No account, no cloud integration, no remote server to connect.
- **Efficient and reliable** - Built with Golang without any third party dependencies.

<p>
  <a href="https://github.com/user-attachments/assets/117c994b-5fd7-435f-ae6f-6379ae6ccfdf"><img src="https://github.com/user-attachments/assets/117c994b-5fd7-435f-ae6f-6379ae6ccfdf" alt="Overview" width="100%"></a>
</p>
<p>
  <a href="https://github.com/user-attachments/assets/d153ecf9-9137-4ef7-ba73-7b65e931ee3c"><img src="https://github.com/user-attachments/assets/d153ecf9-9137-4ef7-ba73-7b65e931ee3c" alt="Signals" width="100%"></a>
</p>
<p>
  <a href="https://github.com/user-attachments/assets/1acf9a35-461f-472c-9732-f8e56aa71cc8"><img src="https://github.com/user-attachments/assets/1acf9a35-461f-472c-9732-f8e56aa71cc8" alt="Events" width="100%"></a>
</p>

## Overview

`eslogger` [captures](https://github.com/drduh/mess/blob/main/setup/local.mess.eslogger.plist) events, such as program launches.

`jq` [filters](https://github.com/drduh/mess/blob/main/setup/exec.jq) events and extracts information.

`mess` [starts](https://github.com/drduh/mess/blob/main/cmd/mess/main.go) a web server bound to localhost.

## Use

See [Setup](setup/README.md) to configure your system, or use the included [example logs](https://github.com/drduh/mess/tree/main/example-logs).

Install [Go](https://go.dev/doc/install).

Build and start the application:

```bash
make serve
```

Then open <http://127.0.0.1:8000> in any browser.
