// ============================================================
// LALAMASA.NET SCRAPER - Cloudflare Worker
// Extracts: Title, Thumbnail, MP4 URL, Source URL
// No FlareSolverr - Pure direct fetch with smart headers
// ============================================================

export default {
  async fetch(request, env) {
    // Handle CORS preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Max-Age': '86400',
        }
      });
    }

    const url = new URL(request.url);
    const targetUrl = url.searchParams.get('url');

    // Validate URL parameter
    if (!targetUrl) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Missing "url" parameter. Example: ?url=https://lalamasa.net/...'
        }, null, 2),
        {
          status: 400,
          headers: {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*'
          }
        }
      );
    }

    try {
      new URL(targetUrl);
    } catch (_) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Invalid URL format. Please provide a valid URL.'
        }, null, 2),
        {
          status: 400,
          headers: {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*'
          }
        }
      );
    }

    // Only allow lalamasa.net URLs
    if (!targetUrl.includes('lalamasa.net')) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'This worker only supports lalamasa.net URLs.'
        }, null, 2),
        {
          status: 400,
          headers: {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*'
          }
        }
      );
    }

    try {
      // Check cache first (if KV is configured)
      let cachedData = null;
      if (env && env.CACHE) {
        const cacheKey = `lalamasa:${targetUrl}`;
        cachedData = await env.CACHE.get(cacheKey);
        if (cachedData) {
          return new Response(cachedData, {
            headers: {
              'Content-Type': 'application/json',
              'Access-Control-Allow-Origin': '*',
              'Cache-Control': 'public, max-age=3600',
              'X-Cache': 'HIT'
            }
          });
        }
      }

      // Fetch HTML with smart headers
      const html = await fetchWithSmartHeaders(targetUrl);

      // Parse the video data
      const result = parseVideoData(html, targetUrl);

      // Cache the result
      if (env && env.CACHE && result.success) {
        await env.CACHE.put(`lalamasa:${targetUrl}`, JSON.stringify(result), {
          expirationTtl: 3600 // 1 hour
        });
      }

      // Return success response
      return new Response(JSON.stringify(result, null, 2), {
        headers: {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'public, max-age=3600',
          'X-Cache': 'MISS'
        }
      });

    } catch (error) {
      console.error('❌ Error:', error.message);
      
      return new Response(
        JSON.stringify({
          success: false,
          error: error.message || 'Failed to fetch video data',
          source_url: targetUrl,
          timestamp: new Date().toISOString()
        }, null, 2),
        {
          status: 500,
          headers: {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*'
          }
        }
      );
    }
  }
};

// ============================================================
// FETCH WITH SMART HEADERS (No FlareSolverr)
// ============================================================

async function fetchWithSmartHeaders(targetUrl) {
  // Try multiple User-Agents
  const userAgents = [
    // Desktop Chrome
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    // Desktop Firefox
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:109.0) Gecko/20100101 Firefox/121.0',
    // Mobile Chrome
    'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
  ];

  let lastError = null;

  for (let i = 0; i < userAgents.length; i++) {
    try {
      console.log(`🔄 Attempt ${i + 1} with User-Agent: ${userAgents[i].substring(0, 50)}...`);

      const response = await fetch(targetUrl, {
        headers: {
          'User-Agent': userAgents[i],
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
          'Accept-Encoding': 'gzip, deflate, br',
          'DNT': '1',
          'Connection': 'keep-alive',
          'Upgrade-Insecure-Requests': '1',
          'Sec-Fetch-Dest': 'document',
          'Sec-Fetch-Mode': 'navigate',
          'Sec-Fetch-Site': 'none',
          'Sec-Fetch-User': '?1',
          'Cache-Control': 'max-age=0',
        }
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const html = await response.text();

      // Validate we got real content
      if (html && html.length > 1000 && html.includes('lalamasa')) {
        console.log(`✅ Fetch successful! (${html.length} bytes)`);
        return html;
      }

      console.log(`⚠️ Response too small or missing content, trying next...`);
      
    } catch (error) {
      console.log(`❌ Attempt ${i + 1} failed:`, error.message);
      lastError = error;
      
      // Wait a bit before retry
      if (i < userAgents.length - 1) {
        await new Promise(resolve => setTimeout(resolve, 500));
      }
    }
  }

  throw new Error(`All fetch attempts failed. Last error: ${lastError?.message || 'Unknown error'}`);
}

// ============================================================
// VIDEO DATA PARSING (Only Title, Thumbnail, MP4, Source URL)
// ============================================================

function parseVideoData(html, sourceUrl) {
  console.log('🔍 Parsing HTML for video data...');

  const result = {
    success: true,
    title: extractTitle(html),
    thumbnail: extractThumbnail(html),
    mp4_url: extractMp4Url(html),
    source_url: sourceUrl,
    scraped_at: new Date().toISOString()
  };

  console.log(`📝 Extracted: Title="${result.title}"`);
  console.log(`📝 Extracted: MP4="${result.mp4_url?.substring(0, 60)}..."`);
  console.log(`📝 Extracted: Thumbnail="${result.thumbnail?.substring(0, 60)}..."`);

  return result;
}

// ============================================================
// EXTRACTION FUNCTIONS
// ============================================================

/**
 * Extract video title
 */
function extractTitle(html) {
  const patterns = [
    // H1 tag (most common)
    /<h1[^>]*>([^<]*)<\/h1>/i,
    // og:title
    /<meta\s+property=["']og:title["']\s+content=["']([^"']*)["']/i,
    // Twitter title
    /<meta\s+name=["']twitter:title["']\s+content=["']([^"']*)["']/i,
    // HTML title
    /<title>([^<]*)<\/title>/i,
    // JSON-LD
    /"name"\s*:\s*"([^"]+)"/i,
  ];

  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match && match[1].trim()) {
      let title = match[1].trim();
      // Clean up common suffixes
      title = title.replace(/\s*[-|]\s*LaLaMasa\.Net.*$/i, '');
      title = title.replace(/\s*[-|]\s*Free.*$/i, '');
      title = title.replace(/\|/g, '').trim();
      
      if (title.length > 3) {
        return title;
      }
    }
  }

  return 'Untitled Video';
}

/**
 * Extract thumbnail URL
 */
function extractThumbnail(html) {
  const patterns = [
    // og:image
    /<meta\s+property=["']og:image["']\s+content=["']([^"']*)["']/i,
    // Twitter image
    /<meta\s+name=["']twitter:image["']\s+content=["']([^"']*)["']/i,
    // JSON-LD thumbnailUrl
    /"thumbnailUrl"\s*:\s*"([^"]+)"/i,
    // Video poster
    /poster=["']([^"']*)["']/i,
    // Any image from cdn.masahub.cc
    /https:\/\/cdn\.masahub\.cc\/pictures\/[^"'\s]+\.(?:jpg|jpeg|png|gif|webp)/i,
  ];

  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match) {
      let url = match[1] || match[0];
      
      // Make absolute URL if relative
      if (url && !url.startsWith('http')) {
        url = 'https://lalamasa.net' + (url.startsWith('/') ? '' : '/') + url;
      }
      
      // Clean URL
      url = url.replace(/&amp;/g, '&');
      
      return url;
    }
  }

  return null;
}

/**
 * Extract direct MP4 video URL
 */
function extractMp4Url(html) {
  let mp4Url = null;

  // Strategy 1: JSON-LD contentUrl
  const jsonLdMatch = html.match(/<script[^>]*type=["']application\/ld\+json["']>([\s\S]*?)<\/script>/gi);
  if (jsonLdMatch) {
    for (const script of jsonLdMatch) {
      try {
        // Remove script tags and get content
        const content = script.replace(/<[^>]*>/g, '').trim();
        const data = JSON.parse(content);
        
        // Check for contentUrl
        if (data.contentUrl) {
          mp4Url = data.contentUrl;
          console.log('✅ MP4 from JSON-LD contentUrl');
          return mp4Url;
        }
        
        // Check for url in mainEntity
        if (data.mainEntity && data.mainEntity.contentUrl) {
          mp4Url = data.mainEntity.contentUrl;
          console.log('✅ MP4 from JSON-LD mainEntity');
          return mp4Url;
        }
      } catch (e) {
        // Continue to next script
      }
    }
  }

  // Strategy 2: Video source tag
  const sourceMatch = html.match(/<source\s+src=["']([^"']+\.mp4)["']/i);
  if (sourceMatch) {
    mp4Url = sourceMatch[1];
    console.log('✅ MP4 from video source tag');
    return mp4Url;
  }

  // Strategy 3: Video src attribute
  const videoSrcMatch = html.match(/<video[^>]*src=["']([^"']+\.mp4)["']/i);
  if (videoSrcMatch) {
    mp4Url = videoSrcMatch[1];
    console.log('✅ MP4 from video src');
    return mp4Url;
  }

  // Strategy 4: Any MP4 URL in the page
  const anyMp4Match = html.match(/https?:\/\/[^\s"']+\.mp4/i);
  if (anyMp4Match) {
    mp4Url = anyMp4Match[0];
    console.log('✅ MP4 from general pattern');
    return mp4Url;
  }

  // Strategy 5: MP4 URL from mydown.biz
  const mydownMatch = html.match(/https?:\/\/[^\s"']*mydown\.biz[^\s"']*\.mp4/i);
  if (mydownMatch) {
    mp4Url = mydownMatch[0];
    console.log('✅ MP4 from mydown.biz');
    return mp4Url;
  }

  // Strategy 6: Check for embed URL with video ID
  const embedMatch = html.match(/embed\.php\?id=([^"'\s&]+)/i);
  if (embedMatch) {
    const videoId = embedMatch[1];
    // Try to construct video URL
    const constructedUrl = `https://ser3.mydown.biz/myfiless/id/${videoId}.mp4`;
    console.log(`✅ Constructed MP4 from embed ID: ${videoId}`);
    return constructedUrl;
  }

  console.log('❌ No MP4 URL found');
  return null;
}
