// Cloudflare Worker script to scrape video data from xbaaz.com
export default {
  async fetch(request) {
    const url = new URL(request.url);
    const targetUrl = url.searchParams.get('url');

    // Validate the URL parameter
    if (!targetUrl) {
      return new Response(
        JSON.stringify({ error: 'Missing "url" parameter. Example: ?url=https://xbaaz.com/...' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Validate that it's a proper URL
    try {
      new URL(targetUrl);
    } catch (_) {
      return new Response(
        JSON.stringify({ error: 'Invalid URL provided.' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    try {
      // Fetch the target page HTML
      const response = await fetch(targetUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        }
      });

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      const html = await response.text();

      // ----- Extraction logic based on your HTML structure -----

      // 1. Extract Title
      // Looking for: <h1>Sexy Hot Figure Babe Big Cock Fuck Full Video</h1>
      const titleMatch = html.match(/<h1[^>]*>([^<]*)<\/h1>/i);
      const title = titleMatch ? titleMatch[1].trim() : 'Title not found';

      // 2. Extract Thumbnail (from multiple possible places)
      let thumbnail = '';
      
      // Try meta property="og:image" first (most reliable)
      const ogImageMatch = html.match(/<meta\s+property=["']og:image["']\s+content=["']([^"']*)["']/i);
      if (ogImageMatch) {
        thumbnail = ogImageMatch[1];
      } else {
        // Try Twitter card image
        const twitterImageMatch = html.match(/<meta\s+name=["']twitter:image["']\s+content=["']([^"']*)["']/i);
        if (twitterImageMatch) {
          thumbnail = twitterImageMatch[1];
        } else {
          // Try post thumbnail from wp-content uploads
          const thumbMatch = html.match(/https:\/\/xbaaz\.com\/wp-content\/uploads\/[^"'\s]+\.(?:jpg|jpeg|png|gif|webp)/i);
          if (thumbMatch) {
            thumbnail = thumbMatch[0];
          }
        }
      }

      // Make thumbnail absolute URL if relative
      if (thumbnail && !thumbnail.startsWith('http')) {
        const baseUrl = new URL(targetUrl);
        thumbnail = new URL(thumbnail, baseUrl.origin).href;
      }

      // 3. Extract Direct MP4 URL (from the iframe's src parameter)
      let mp4Url = '';

      // Pattern to find the iframe src that contains player-x.php
      const iframeMatch = html.match(/<iframe[^>]*src=["']([^"']*player-x\.php[^"']*)["']/i);
      if (iframeMatch) {
        const iframeSrc = iframeMatch[1];
        // Parse the src URL to get the 'q' parameter
        const iframeUrl = new URL(iframeSrc, 'https://xbaaz.com');
        const encodedData = iframeUrl.searchParams.get('q');
        
        if (encodedData) {
          // Decode the Base64 encoded data
          try {
            const decodedData = atob(encodedData);
            // Extract the mp4 URL from the decoded data
            // Looking for: src="https://upserv.xyz/... .mp4"
            const mp4Match = decodedData.match(/src=["']([^"']+\.mp4)["']/i);
            if (mp4Match) {
              mp4Url = mp4Match[1];
            }
          } catch (e) {
            // If base64 decoding fails, try to find mp4 directly in iframe src
            const directMp4Match = iframeSrc.match(/https?:\/\/[^"']+\.mp4/i);
            if (directMp4Match) {
              mp4Url = directMp4Match[0];
            }
          }
        }
      }

      // If no mp4 found in iframe, try direct video source
      if (!mp4Url) {
        const videoSourceMatch = html.match(/<source\s+src=["']([^"']+\.mp4)["']/i);
        if (videoSourceMatch) {
          mp4Url = videoSourceMatch[1];
        }
      }

      // Clean and validate the mp4 URL
      if (mp4Url) {
        // Ensure it's absolute
        if (!mp4Url.startsWith('http')) {
          const baseUrl = new URL(targetUrl);
          mp4Url = new URL(mp4Url, baseUrl.origin).href;
        }
        // Decode URL encoding (if any)
        mp4Url = decodeURIComponent(mp4Url);
      }

      // Build the response data
      const result = {
        success: true,
        title: title,
        thumbnail: thumbnail || null,
        mp4: mp4Url || null,
        source_url: targetUrl,
        scraped_at: new Date().toISOString()
      };

      // Return JSON response
      return new Response(
        JSON.stringify(result, null, 2),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'public, max-age=3600'
          }
        }
      );

    } catch (error) {
      // Error handling
      return new Response(
        JSON.stringify({
          success: false,
          error: error.message,
          source_url: targetUrl,
          timestamp: new Date().toISOString()
        }),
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
