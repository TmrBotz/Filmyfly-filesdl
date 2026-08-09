// Cloudflare Worker with FlareSolverr integration
// Bypasses Cloudflare protection to scrape video data

/**
 * Fetch HTML using FlareSolverr to bypass Cloudflare
 */
async function fetchWithFlareSolverr(targetUrl, env) {
  // Use environment variable or default to public Koyeb instance
  const FLARESOLVERR_URL = env.FLARESOLVERR_URL || 'https://supposed-narwhal-tmrbotz02-31218ef9.koyeb.app/v1';
  
  console.log(`🌐 Fetching URL via FlareSolverr: ${targetUrl}`);

  const requestBody = {
    cmd: 'request.get',
    url: targetUrl,
    maxTimeout: 60000, // 60 seconds timeout
  };

  try {
    const response = await fetch(FLARESOLVERR_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
      throw new Error(`FlareSolverr HTTP error: ${response.status} - ${response.statusText}`);
    }

    const result = await response.json();

    if (result.status !== 'ok') {
      throw new Error(`FlareSolverr error: ${result.message || 'Unknown error'}`);
    }

    console.log(`✅ Successfully fetched HTML (${result.solution.response.length} bytes)`);

    return result.solution.response;
  } catch (error) {
    console.error('❌ FlareSolverr request failed:', error.message);
    
    // Fallback: Try direct fetch with enhanced headers
    console.log('🔄 Attempting direct fetch as fallback...');
    try {
      const directResponse = await fetch(targetUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
          'Cache-Control': 'no-cache',
        }
      });

      if (directResponse.ok) {
        console.log('✅ Direct fetch succeeded!');
        return await directResponse.text();
      } else {
        throw new Error(`Direct fetch failed with status: ${directResponse.status}`);
      }
    } catch (fallbackError) {
      throw new Error(`Both FlareSolverr and direct fetch failed. FlareSolverr error: ${error.message}. Fallback error: ${fallbackError.message}`);
    }
  }
}

/**
 * Parse video data from HTML
 */
function parseVideoData(html, sourceUrl) {
  console.log('🔍 Parsing HTML for video data...');

  const result = {
    success: true,
    title: extractTitle(html),
    thumbnail: extractThumbnail(html),
    mp4: extractMp4(html),
    source_url: sourceUrl,
    scraped_at: new Date().toISOString()
  };

  console.log(`📝 Extracted: Title="${result.title}", Thumbnail="${result.thumbnail?.substring(0, 50)}...", MP4="${result.mp4?.substring(0, 50)}..."`);
  
  return result;
}

/**
 * Extract video title from HTML
 */
function extractTitle(html) {
  // Try multiple patterns
  const patterns = [
    /<h1[^>]*>([^<]*)<\/h1>/i,
    /<meta\s+property=["']og:title["']\s+content=["']([^"']*)["']/i,
    /<title>([^<]*)<\/title>/i,
  ];

  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match && match[1].trim()) {
      let title = match[1].trim();
      // Clean up common suffixes
      title = title.replace(/\s*[-|]\s*Xbaaz\.com.*$/i, '');
      title = title.replace(/\s*[-|]\s*Free Desi Porn Videos.*$/i, '');
      return title;
    }
  }

  return 'Untitled Video';
}

/**
 * Extract thumbnail URL from HTML
 */
function extractThumbnail(html) {
  // Try multiple patterns
  const patterns = [
    /<meta\s+property=["']og:image["']\s+content=["']([^"']*)["']/i,
    /<meta\s+name=["']twitter:image["']\s+content=["']([^"']*)["']/i,
    /<img[^>]+class=["'][^"']*wp-post-image[^"']*["'][^>]+src=["']([^"']*)["']/i,
    /https:\/\/xbaaz\.com\/wp-content\/uploads\/[^"'\s]+\.(?:jpg|jpeg|png|gif|webp)/i,
  ];

  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match) {
      let url = match[1] || match[0];
      // Make absolute URL if relative
      if (url && !url.startsWith('http')) {
        url = 'https://xbaaz.com' + (url.startsWith('/') ? '' : '/') + url;
      }
      return url;
    }
  }

  return null;
}

/**
 * Extract MP4 video URL from HTML
 */
function extractMp4(html) {
  let mp4Url = null;

  // Strategy 1: Look for iframe with player-x.php
  const iframeMatch = html.match(/<iframe[^>]*src=["']([^"']*player-x\.php[^"']*)["']/i);
  if (iframeMatch) {
    const iframeSrc = iframeMatch[1];
    console.log('📺 Found player-x.php iframe');
    
    // Try to parse the 'q' parameter
    try {
      const iframeUrl = new URL(iframeSrc, 'https://xbaaz.com');
      const encodedData = iframeUrl.searchParams.get('q');
      
      if (encodedData) {
        const decodedData = atob(encodedData);
        const mp4Match = decodedData.match(/src=["']([^"']+\.mp4)["']/i);
        if (mp4Match) {
          mp4Url = mp4Match[1];
          console.log('✅ MP4 found in iframe decoded data');
        }
      }
    } catch (e) {
      console.log('⚠️ Failed to decode iframe parameter:', e.message);
    }

    // If not found, try direct mp4 in iframe
    if (!mp4Url) {
      const directMp4Match = iframeSrc.match(/https?:\/\/[^"']+\.mp4/i);
      if (directMp4Match) {
        mp4Url = directMp4Match[0];
        console.log('✅ MP4 found directly in iframe src');
      }
    }
  }

  // Strategy 2: Look for video source
  if (!mp4Url) {
    const sourceMatch = html.match(/<source\s+src=["']([^"']+\.mp4)["']/i);
    if (sourceMatch) {
      mp4Url = sourceMatch[1];
      console.log('✅ MP4 found in video source');
    }
  }

  // Strategy 3: Look for any mp4 URL
  if (!mp4Url) {
    const anyMp4Match = html.match(/https?:\/\/[^\s"']+\.mp4/i);
    if (anyMp4Match) {
      mp4Url = anyMp4Match[0];
      console.log('✅ MP4 found in general URL pattern');
    }
  }

  // Clean and validate the URL
  if (mp4Url) {
    try {
      // Decode URL encoding
      mp4Url = decodeURIComponent(mp4Url);
      
      // Ensure it's absolute
      if (!mp4Url.startsWith('http')) {
        mp4Url = new URL(mp4Url, 'https://xbaaz.com').href;
      }
    } catch (e) {
      console.log('⚠️ URL cleaning failed:', e.message);
    }
  }

  return mp4Url || null;
}

/**
 * Create error response
 */
function createErrorResponse(message, status = 500) {
  return new Response(
    JSON.stringify({
      success: false,
      error: message,
      timestamp: new Date().toISOString()
    }, null, 2),
    {
      status: status,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-cache'
      }
    }
  );
}

// ============================================
// ONLY ONE export default statement here
// ============================================
export default {
  async fetch(request, env) {
    // Handle CORS preflight requests
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Max-Age': '86400',
        }
      });
    }

    const url = new URL(request.url);
    const targetUrl = url.searchParams.get('url');

    // Validate URL parameter
    if (!targetUrl) {
      return createErrorResponse('Missing "url" parameter. Example: ?url=https://xbaaz.com/...', 400);
    }

    try {
      // Validate URL format
      new URL(targetUrl);
    } catch (_) {
      return createErrorResponse('Invalid URL format. Please provide a valid URL.', 400);
    }

    // Check if it's an xbaaz.com URL
    if (!targetUrl.includes('xbaaz.com')) {
      return createErrorResponse('This worker only supports xbaaz.com URLs at the moment.', 400);
    }

    try {
      // Try to get from cache first (if KV is configured)
      let cachedData = null;
      if (env.CACHE) {
        const cacheKey = `video:${targetUrl}`;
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

      // Fetch HTML using FlareSolverr
      const html = await fetchWithFlareSolverr(targetUrl, env);

      // Parse the HTML
      const result = parseVideoData(html, targetUrl);

      // Cache the result if KV is configured
      if (env.CACHE && result.success) {
        await env.CACHE.put(`video:${targetUrl}`, JSON.stringify(result), {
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
      console.error('Error:', error.message);
      return createErrorResponse(error.message, 500);
    }
  }
};
