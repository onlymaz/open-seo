#!/usr/bin/env python3
"""
SSH and SFTP execution worker using Paramiko.
Accepts a JSON payload via stdin and outputs a JSON result to stdout.
"""
import io
import json
import os
import socket
import sys
import paramiko


def load_private_key(key_str_or_path):
    if not key_str_or_path:
        return None
    if "BEGIN" in key_str_or_path:
        buffer = io.StringIO(key_str_or_path)
        for key_class in (paramiko.RSAKey, paramiko.Ed25519Key, paramiko.ECDSAKey):
            try:
                buffer.seek(0)
                return key_class.from_private_key(buffer)
            except Exception:
                continue
        raise ValueError("Unsupported or invalid inline private key format")
    else:
        for key_class in (paramiko.RSAKey, paramiko.Ed25519Key, paramiko.ECDSAKey):
            try:
                return key_class.from_private_key_file(key_str_or_path)
            except Exception:
                continue
        raise ValueError(f"Could not load private key from file: {key_str_or_path}")


def main():
    try:
        raw_input = sys.stdin.read()
        if not raw_input.strip():
            print(json.dumps({"success": False, "error": "Empty request input", "errorType": "INVALID_INPUT"}))
            sys.exit(0)
        req = json.loads(raw_input)
    except Exception as exc:
        print(json.dumps({"success": False, "error": f"JSON parse error: {str(exc)}", "errorType": "INVALID_INPUT"}))
        sys.exit(0)

    host = req.get("host")
    port = int(req.get("port", 22))
    username = req.get("username")
    password = req.get("password")
    private_key_val = req.get("privateKey") or req.get("private_key")
    action = req.get("action", "exec")
    timeout = float(req.get("timeout", 15.0))

    if not host or not username:
        print(json.dumps({"success": False, "error": "Missing host or username", "errorType": "INVALID_INPUT"}))
        sys.exit(0)

    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())

    pkey = None
    if private_key_val:
        try:
            pkey = load_private_key(private_key_val)
        except Exception as exc:
            print(json.dumps({
                "success": False,
                "error": f"Private key error: {str(exc)}",
                "errorType": "AUTH_FAILED",
                "exitCode": 1,
            }))
            sys.exit(0)

    try:
        client.connect(
            hostname=host,
            port=port,
            username=username,
            password=password,
            pkey=pkey,
            timeout=timeout,
            banner_timeout=timeout,
            auth_timeout=timeout,
            look_for_keys=False,
            allow_agent=False,
        )
    except paramiko.AuthenticationException as exc:
        print(json.dumps({
            "success": False,
            "error": f"Authentication failed: invalid credentials ({str(exc)})",
            "errorType": "AUTH_FAILED",
            "exitCode": 1,
            "stderr": "Authentication failed: invalid credentials",
        }))
        sys.exit(0)
    except (socket.timeout, TimeoutError) as exc:
        print(json.dumps({
            "success": False,
            "error": f"Host unreachable or connection timed out: {host}:{port}",
            "errorType": "UNREACHABLE_HOST",
            "exitCode": 1,
            "stderr": f"Connection timed out: {str(exc)}",
        }))
        sys.exit(0)
    except (socket.error, ConnectionRefusedError, OSError) as exc:
        print(json.dumps({
            "success": False,
            "error": f"Host unreachable or connection refused: {host}:{port} ({str(exc)})",
            "errorType": "UNREACHABLE_HOST",
            "exitCode": 1,
            "stderr": f"Connection refused or network error: {str(exc)}",
        }))
        sys.exit(0)
    except Exception as exc:
        print(json.dumps({
            "success": False,
            "error": f"SSH connection failed: {str(exc)}",
            "errorType": "GENERIC",
            "exitCode": 1,
            "stderr": str(exc),
        }))
        sys.exit(0)

    try:
        if action == "exec":
            command = req.get("command", "")
            stdin, stdout, stderr = client.exec_command(command, timeout=timeout)
            out_str = stdout.read().decode("utf-8", errors="replace")
            err_str = stderr.read().decode("utf-8", errors="replace")
            exit_code = stdout.channel.recv_exit_status()
            client.close()
            print(json.dumps({
                "success": exit_code == 0,
                "exitCode": exit_code,
                "stdout": out_str,
                "stderr": err_str,
                "error": err_str if exit_code != 0 else None,
            }))
            return

        # SFTP operations
        sftp = client.open_sftp()

        if action == "exists":
            file_path = req.get("path")
            try:
                sftp.stat(file_path)
                exists = True
            except IOError:
                exists = False
            sftp.close()
            client.close()
            print(json.dumps({"success": True, "exists": exists}))
            return

        if action == "read":
            file_path = req.get("path")
            try:
                with sftp.open(file_path, "r") as f:
                    content = f.read().decode("utf-8", errors="replace")
                sftp.close()
                client.close()
                print(json.dumps({"success": True, "content": content}))
            except IOError as exc:
                sftp.close()
                client.close()
                print(json.dumps({
                    "success": False,
                    "error": f"Target file not found: {file_path}",
                    "errorType": "FILE_NOT_FOUND",
                    "stderr": str(exc),
                }))
            return

        if action == "write":
            file_path = req.get("path")
            content = req.get("content", "")
            try:
                with sftp.open(file_path, "w") as f:
                    f.write(content.encode("utf-8"))
                sftp.close()
                client.close()
                print(json.dumps({"success": True}))
            except IOError as exc:
                sftp.close()
                client.close()
                print(json.dumps({
                    "success": False,
                    "error": f"Failed to write file {file_path}: {str(exc)}",
                    "errorType": "WRITE_FAILED",
                    "stderr": str(exc),
                }))
            return

        if action == "copy":
            source_path = req.get("sourcePath")
            dest_path = req.get("destinationPath")
            try:
                # Read source and write to dest via sftp
                with sftp.open(source_path, "rb") as sf:
                    data = sf.read()
                with sftp.open(dest_path, "wb") as df:
                    df.write(data)
                sftp.close()
                client.close()
                print(json.dumps({"success": True}))
            except IOError as exc:
                sftp.close()
                client.close()
                print(json.dumps({
                    "success": False,
                    "error": f"Failed to copy {source_path} to {dest_path}: {str(exc)}",
                    "errorType": "COPY_FAILED",
                    "stderr": str(exc),
                }))
            return

        sftp.close()
        client.close()
        print(json.dumps({"success": False, "error": f"Unknown action: {action}"}))
    except Exception as exc:
        try:
            client.close()
        except Exception:
            pass
        print(json.dumps({
            "success": False,
            "error": f"Operation failed: {str(exc)}",
            "errorType": "GENERIC",
            "exitCode": 1,
            "stderr": str(exc),
        }))


if __name__ == "__main__":
    main()
