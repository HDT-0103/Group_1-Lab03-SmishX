"""SSRF protection for every request the worker makes on behalf of an SMS URL.

Rules: http/https only, no credentials in the URL, allow-listed ports, host must resolve
only to globally routable addresses (blocks loopback, RFC1918, link-local incl. the
169.254.169.254 metadata address, CGNAT, multicast, reserved, IPv4-mapped IPv6 of those).
Redirects are followed manually so each hop is re-validated, and the TCP connect itself is
re-checked (install_connect_guard) to close the DNS-rebinding gap for `requests`.
"""
import ipaddress
import socket
import threading
from typing import List, Optional, Tuple
from urllib.parse import urljoin, urlsplit

import requests

from .recorder import PublicError

ALLOWED_PORTS = {80, 443, 8080, 8443}
BLOCKED_HOSTNAMES = {"localhost", "metadata.google.internal", "metadata", "instance-data"}
BLOCKED_SUFFIXES = (".localhost", ".local", ".internal", ".lan", ".home", ".corp", ".intranet")
REDIRECT_CODES = {301, 302, 303, 307, 308}


class BlockedURL(PublicError):
    """Raised when a URL or address violates the SSRF policy."""

    def __init__(self, reason: str):
        super().__init__(f"blocked by SSRF policy: {reason}")


class UnresolvableHost(BlockedURL):
    """Host does not resolve: a dead link, not an SSRF attempt (still never fetched)."""

    def __init__(self):
        PublicError.__init__(self, "DNS resolution failed: host does not resolve")


def _ip_ok(ip: ipaddress._BaseAddress) -> bool:
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    if isinstance(ip, ipaddress.IPv6Address) and ip.sixtofour is not None:
        if not _ip_ok(ip.sixtofour):
            return False
    return ip.is_global and not ip.is_multicast


def resolve_public(host: str, port: int) -> List[str]:
    """Resolve host and return its addresses; raise BlockedURL if ANY is non-public."""
    host = host.strip("[]").rstrip(".").lower()
    if not host:
        raise BlockedURL("empty host")
    if host in BLOCKED_HOSTNAMES or host.endswith(BLOCKED_SUFFIXES):
        raise BlockedURL("internal hostname")
    try:  # literal IP (incl. decimal/hex forms resolved by getaddrinfo below)
        ip = ipaddress.ip_address(host)
        if not _ip_ok(ip):
            raise BlockedURL("non-public IP address")
        return [str(ip)]
    except ValueError:
        pass
    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except socket.gaierror as e:
        raise UnresolvableHost() from e
    addrs = []
    for info in infos:
        ip = ipaddress.ip_address(info[4][0].split("%")[0])
        if not _ip_ok(ip):
            raise BlockedURL("host resolves to a non-public address")
        addrs.append(str(ip))
    if not addrs:
        raise BlockedURL("no address")
    return addrs


def validate_url(url: str) -> str:
    """Return the URL if it is safe to fetch, else raise BlockedURL."""
    try:
        parts = urlsplit(url.strip())
        port = parts.port
    except ValueError as e:
        raise BlockedURL("malformed URL") from e
    if parts.scheme not in ("http", "https"):
        raise BlockedURL("scheme not allowed")
    if parts.username or parts.password:
        raise BlockedURL("credentials in URL")
    if not parts.hostname:
        raise BlockedURL("no host")
    port = port or (443 if parts.scheme == "https" else 80)
    if port not in ALLOWED_PORTS:
        raise BlockedURL("port not allowed")
    resolve_public(parts.hostname, port)
    return url.strip()


def host_is_public(url_or_host: str) -> bool:
    """Used for tools that only receive a domain (WHOIS)."""
    try:
        s = url_or_host if "//" in url_or_host else "http://" + url_or_host
        validate_url(s)
        return True
    except BlockedURL:
        return False


def follow_redirects(url: str, headers: dict, timeout: float, max_redirects: int
                     ) -> Tuple[List[Tuple[str, int]], Optional[str]]:
    """HEAD the URL, following redirects manually with per-hop validation.

    Returns (chain, error). chain mirrors the original: [(url, status), ...] where the
    last item is the final response. error is None on success, else a short reason
    (the chain then holds the hops reached so far).
    """
    chain: List[Tuple[str, int]] = []
    current = url
    for _ in range(max_redirects + 1):
        try:
            validate_url(current)
        except BlockedURL as e:
            return chain, str(e)
        try:
            r = requests.head(current, headers=headers, timeout=timeout, allow_redirects=False)
        except requests.exceptions.Timeout:
            return chain, "timeout"
        except (requests.exceptions.RequestException, BlockedURL) as e:
            return chain, f"request failed ({type(e).__name__})"
        chain.append((current, r.status_code))
        loc = r.headers.get("Location")
        if r.status_code in REDIRECT_CODES and loc:
            current = urljoin(current, loc)
            continue
        return chain, None
    return chain, f"more than {max_redirects} redirects"


# ---- connect-time guard (DNS-rebinding defence for `requests`/urllib3) -----------------
_installed = False
_lock = threading.Lock()


def install_connect_guard() -> None:
    """Make urllib3 refuse to connect to non-public addresses and connect to the exact
    address that was validated (no second DNS lookup)."""
    global _installed
    with _lock:
        if _installed:
            return
        import urllib3.util.connection as u3c

        original = u3c.create_connection

        def guarded(address, timeout=socket._GLOBAL_DEFAULT_TIMEOUT, source_address=None,
                    socket_options=None):
            host, port = address
            try:
                ips = resolve_public(host, port)
            except BlockedURL as e:
                raise OSError(str(e)) from e
            return original((ips[0], port), timeout, source_address, socket_options)

        u3c.create_connection = guarded
        _installed = True
