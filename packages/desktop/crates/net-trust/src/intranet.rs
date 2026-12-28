//! Keep the Windows desktop on loopback, RFC 1918 and IPv6 unique local addresses.
//! Check the resolved addresses given to the transport, including on redirects.
use std::net::IpAddr;

pub fn allows(ip: IpAddr) -> bool {
    match ip.to_canonical() {
        IpAddr::V4(v4) => v4.is_loopback() || v4.is_private(),
        IpAddr::V6(v6) => v6.is_loopback() || v6.is_unique_local(),
    }
}

#[derive(Debug, Default)]
pub(crate) struct Resolver(ureq::unversioned::resolver::DefaultResolver);

impl ureq::unversioned::resolver::Resolver for Resolver {
    fn resolve(
        &self,
        uri: &ureq::http::Uri,
        config: &ureq::config::Config,
        timeout: ureq::unversioned::transport::NextTimeout,
    ) -> Result<ureq::unversioned::resolver::ResolvedSocketAddrs, ureq::Error> {
        let addresses = self.0.resolve(uri, config, timeout)?;
        if addresses.is_empty() || addresses.iter().any(|addr| !allows(addr.ip())) {
            return Err(ureq::Error::Io(std::io::Error::new(
                std::io::ErrorKind::PermissionDenied,
                "shiyou: public network disabled",
            )));
        }
        Ok(addresses)
    }
}
