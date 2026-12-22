"""One disposable Nginx process for verify-linux.mjs. Python 3.6+, stdlib only."""
import hashlib
import http.client
import io
import json
import os
from pathlib import Path
import platform
import pwd
import re
import shutil
import signal
import ssl
import subprocess
import sys
import tempfile
import time
import zipfile


def send(event, **details):
    print(json.dumps(dict(event=event, **details)), flush=True)


def stop(signum, frame):
    raise SystemExit(1)


def unpack(stream, header):
    data = stream.read(header["length"])
    if hashlib.sha256(data).hexdigest() != header["digest"]:
        raise ValueError("Site transfer incomplete")
    files = {}
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        for entry in archive.infolist():
            path = entry.filename
            if not re.fullmatch(r"site/(?:[\w-]+/)*[\w.-]+\.[a-z0-9]+|tcw\.conf", path, re.ASCII):
                raise ValueError("Unexpected release path")
            if path in files:
                raise ValueError("Duplicate release path")
            content = archive.read(entry)
            Path(path).parent.mkdir(exist_ok=True, parents=True)
            Path(path).write_bytes(content)
            files[path] = hashlib.sha256(content).hexdigest()
    return files


def configure(domain, port):
    # The key and certificate never leave this directory except for the public
    # certificate returned over the verified SSH channel.
    Path("request.cnf").write_text(
        "[req]\nprompt=no\ndistinguished_name=dn\nx509_extensions=ext\n"
        "[dn]\nCN=" + domain + "\n[ext]\nsubjectAltName=DNS:" + domain +
        ",IP:127.0.0.1\nextendedKeyUsage=serverAuth\n", encoding="ascii")
    subprocess.run(["openssl", "req", "-config", "request.cnf", "-x509",
                    "-newkey", "rsa:2048", "-nodes", "-days", "1",
                    "-keyout", "site.key", "-out", "site.crt"],
                   stdin=subprocess.DEVNULL, stderr=subprocess.PIPE, check=True)
    site = Path("tcw.conf").read_text(encoding="utf-8")
    if site.count("/srv/tcw/site/;") != 1:
        raise ValueError("Expected the release alias in tcw.conf")
    site = site.replace("/srv/tcw/site/;", str(Path.cwd()) + "/site/;")
    # No inherited system http block, global logs, public listeners or service signals.
    Path("nginx.conf").write_text("""
daemon off;
master_process off;
pid nginx.pid;
error_log stderr warn;
events { worker_connections 64; }
http {
    access_log off;
    client_body_temp_path body;
    proxy_temp_path proxy;
    fastcgi_temp_path fastcgi;
    scgi_temp_path scgi;
    uwsgi_temp_path uwsgi;
    server {
        listen 127.0.0.1:%d ssl;
        server_name %s;
        ssl_certificate site.crt;
        ssl_certificate_key site.key;
        ssl_protocols TLSv1.2;
        location / { return 404; }
        %s
    }
}
""" % (port, domain, site), encoding="utf-8")


def verify(files, domain, port):
    # Compare the actual HTTP representation of every published file with
    # the downloaded archive, including assets the two browsers may not open.
    ctx = ssl.create_default_context(cafile="site.crt")
    conn = http.client.HTTPSConnection("127.0.0.1", port, context=ctx, timeout=10)

    def get(path):
        conn.request("GET", path, headers={"Host": domain + ":" + str(port)})
        res = conn.getresponse()
        return res, res.read()

    try:
        for path, digest in files.items():
            if not path.startswith("site/"):
                continue
            response, body = get("/tcw/" + path[5:])
            if response.status != 200 or hashlib.sha256(body).hexdigest() != digest:
                raise ValueError("Published content mismatch: " + path)
            expected = {
                ".mjs": "text/javascript", ".js": "text/javascript",
                ".css": "text/css", ".html": "text/html", ".json": "application/json",
                ".ttf": "font/ttf", ".svg": "image/svg+xml", ".png": "image/png",
            }.get(Path(path).suffix)
            if expected and response.headers.get_content_type() != expected:
                raise ValueError("Wrong MIME type: " + path)
            if (response.getheader("Cache-Control") != "no-cache" or
                    response.getheader("X-Content-Type-Options") != "nosniff"):
                raise ValueError("Wrong release headers: " + path)

        for path in ("/", "/tcw/INDEX.html", "/tcw/unknown.mjs", "/tcw/tcw.conf",
                     "/tcw/SHA256SUMS", "/tcw/assets/"):
            if get(path)[0].status not in (403, 404):
                raise ValueError("Unexpected route: " + path)
    finally:
        conn.close()


def run(nginx, domain, port, files, stream):
    command = [nginx, "-p", str(Path.cwd()) + "/", "-c", "nginx.conf"]
    subprocess.run(command + ["-t"], stdin=subprocess.DEVNULL, check=True)
    proc = subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL)
    try:
        for _ in range(100):
            if proc.poll() is not None:
                raise RuntimeError("Test Nginx exited during startup")
            if Path("nginx.pid").exists() and Path("nginx.pid").read_text().strip() == str(proc.pid):
                break
            time.sleep(0.05)
        else:
            raise RuntimeError("Test Nginx did not become ready")
        verify(files, domain, port)
        send("ready", certificate=Path("site.crt").read_text(), count=len(files) - 1)
        # EOF also closes the site if the client exits without a normal shutdown.
        stream.readline()
        if proc.poll() is not None:
            raise RuntimeError("Test Nginx exited early")
    finally:
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()


def main():
    os.chdir("/")
    os.umask(0o077)
    if os.getuid() == 0:
        user = pwd.getpwnam("nobody")
        os.setgroups([])
        os.setgid(user.pw_gid)
        os.setuid(user.pw_uid)
    if os.geteuid() == 0:
        raise RuntimeError("Refusing to run the site as root")
    os.environ["PATH"] = "/usr/sbin:/usr/bin:/sbin:/bin"
    nginx = shutil.which("nginx")
    if not nginx or not shutil.which("openssl"):
        raise RuntimeError("Test requires nginx and openssl")
    version = subprocess.check_output([nginx, "-v"], stderr=subprocess.STDOUT)
    for sig in (signal.SIGHUP, signal.SIGINT, signal.SIGTERM, signal.SIGALRM):
        signal.signal(sig, stop)
    signal.alarm(1200)
    stream = sys.stdin.buffer
    header = json.loads(stream.readline(4096))
    domain, port = header["domain"], header["port"]
    if not re.fullmatch("[a-z0-9.-]{1,253}", domain) or not 1024 < port < 65536:
        raise ValueError("Invalid test host or port")
    folder = tempfile.TemporaryDirectory(prefix="tcw-verify-", dir="/tmp")
    try:
        with folder as work:
            send("staging", platform=platform.system(), arch=platform.machine(),
                 nginx=version.decode().strip(), workspace=work)
            os.chdir(work)
            try:
                files = unpack(stream, header)
                configure(domain, port)
                run(nginx, domain, port, files, stream)
            finally:
                os.chdir("/")
    finally:
        if not os.path.lexists(folder.name):
            send("cleaned")


if __name__ == "__main__":
    main()
