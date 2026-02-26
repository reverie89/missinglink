/**
 * Browser fingerprint profiles for anti-bot evasion.
 * Each profile bundles a UA with the exact headers that browser emits,
 * making requests self-consistent and indistinguishable from real traffic.
 */

export interface BrowserProfile {
  headers: Record<string, string>
}

// Accept headers by browser family
const CHROME_ACCEPT = 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7'
const FIREFOX_ACCEPT = 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8'
const SAFARI_ACCEPT = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'

// Accept-Language pool — rotate for variety
const ACCEPT_LANGUAGES = [
  'en-US,en;q=0.9',
  'en-GB,en;q=0.9',
  'en-US,en;q=0.8',
  'fr-FR,fr;q=0.9,en-US;q=0.8,en;q=0.7',
  'de-DE,de;q=0.9,en-US;q=0.8,en;q=0.7',
  'es-ES,es;q=0.9,en;q=0.8',
  'en-CA,en;q=0.9',
  'en-AU,en;q=0.9',
]

const COMMON = {
  'Accept-Encoding': 'gzip, deflate, br',
  'Upgrade-Insecure-Requests': '1',
  'Cache-Control': 'max-age=0',
  'Connection': 'keep-alive',
}

const CHROME_FETCH = {
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'none',
  'Sec-Fetch-User': '?1',
}

const FIREFOX_FETCH = {
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'none',
}

// Profiles — UA and sec-ch-ua must be self-consistent
const BASE_PROFILES: Omit<BrowserProfile, never>[] = [
  // Chrome 131 / Windows
  {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Accept': CHROME_ACCEPT,
      'sec-ch-ua': '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
      'sec-ch-ua-mobile': '?0',
      'sec-ch-ua-platform': '"Windows"',
      ...CHROME_FETCH,
      ...COMMON,
    },
  },
  // Chrome 131 / macOS
  {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Accept': CHROME_ACCEPT,
      'sec-ch-ua': '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
      'sec-ch-ua-mobile': '?0',
      'sec-ch-ua-platform': '"macOS"',
      ...CHROME_FETCH,
      ...COMMON,
    },
  },
  // Chrome 130 / Linux
  {
    headers: {
      'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
      'Accept': CHROME_ACCEPT,
      'sec-ch-ua': '"Google Chrome";v="130", "Chromium";v="130", "Not_A Brand";v="24"',
      'sec-ch-ua-mobile': '?0',
      'sec-ch-ua-platform': '"Linux"',
      ...CHROME_FETCH,
      ...COMMON,
    },
  },
  // Edge 131 / Windows
  {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
      'Accept': CHROME_ACCEPT,
      'sec-ch-ua': '"Microsoft Edge";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
      'sec-ch-ua-mobile': '?0',
      'sec-ch-ua-platform': '"Windows"',
      ...CHROME_FETCH,
      ...COMMON,
    },
  },
  // Edge 130 / macOS
  {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0',
      'Accept': CHROME_ACCEPT,
      'sec-ch-ua': '"Microsoft Edge";v="130", "Chromium";v="130", "Not_A Brand";v="24"',
      'sec-ch-ua-mobile': '?0',
      'sec-ch-ua-platform': '"macOS"',
      ...CHROME_FETCH,
      ...COMMON,
    },
  },
  // Firefox 132 / Windows
  {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0',
      'Accept': FIREFOX_ACCEPT,
      ...FIREFOX_FETCH,
      ...COMMON,
    },
  },
  // Firefox 131 / macOS
  {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:131.0) Gecko/20100101 Firefox/131.0',
      'Accept': FIREFOX_ACCEPT,
      ...FIREFOX_FETCH,
      ...COMMON,
    },
  },
  // Firefox 130 / Linux
  {
    headers: {
      'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0',
      'Accept': FIREFOX_ACCEPT,
      ...FIREFOX_FETCH,
      ...COMMON,
    },
  },
  // Safari 17 / macOS
  {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_2_1) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Safari/605.1.15',
      'Accept': SAFARI_ACCEPT,
      ...COMMON,
    },
  },
  // Safari 17 / iPhone (mobile UA — triggers different anti-bot paths)
  {
    headers: {
      'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1',
      'Accept': SAFARI_ACCEPT,
      ...COMMON,
    },
  },
]

function randomItem<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]
}

export function getRandomProfile(): BrowserProfile {
  const base = randomItem(BASE_PROFILES)
  // Randomise Accept-Language per request for additional variety
  return {
    headers: {
      ...base.headers,
      'Accept-Language': randomItem(ACCEPT_LANGUAGES),
    },
  }
}
