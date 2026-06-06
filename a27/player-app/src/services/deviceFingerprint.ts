import Fingerprint2 from 'fingerprintjs2';

export async function generateDeviceFingerprint(): Promise<string> {
  const components = await Fingerprint2.getPromise();
  const values = components.map((component: any) => component.value);
  const fingerprint = Fingerprint2.x64hash128(values.join(''), 31);
  return fingerprint;
}

export function getDeviceName(): string {
  return `${navigator.platform} - ${navigator.userAgent.split(' ')[0]}`;
}

export function getOS(): string {
  const ua = navigator.userAgent;
  if (ua.includes('Win')) return 'Windows';
  if (ua.includes('Mac')) return 'macOS';
  if (ua.includes('Linux')) return 'Linux';
  if (ua.includes('Android')) return 'Android';
  if (ua.includes('iOS')) return 'iOS';
  return 'Unknown';
}
