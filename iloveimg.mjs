import fs from "node:fs/promises";
import path from "node:path";

const DEFAULT_USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";

const TOOL_CATALOG = {
  compress_image: {
    slug: "compress-image",
    name: "Compress IMAGE",
    description: "Compress JPG, PNG, SVG or GIF with best quality and compression ratio",
    category: "Optimize"
  },
  resize_image: {
    slug: "resize-image",
    name: "Resize IMAGE",
    description: "Resize JPG, PNG, SVG or GIF by defining new height and width pixels or percentages",
    category: "Modify"
  },
  crop_image: {
    slug: "crop-image",
    name: "Crop IMAGE",
    description: "Crop JPG, PNG or GIF by defining rectangle in pixels",
    category: "Modify"
  },
  convert_to_jpg: {
    slug: "convert-to-jpg",
    name: "Convert to JPG",
    description: "Convert PNG, GIF, TIF, PSD, SVG, WEBP, HEIC or RAW to JPG format",
    category: "Convert"
  },
  convert_from_jpg: {
    slug: "jpg-to-image",
    name: "Convert from JPG",
    description: "Transform JPG to PNG, static GIF or animated GIF",
    category: "Convert"
  },
  rotate_image: {
    slug: "rotate-image",
    name: "Rotate IMAGE",
    description: "Rotate multiple JPG, PNG or GIF images at once",
    category: "Modify"
  },
  upscale_image: {
    slug: "upscale-image",
    name: "Upscale Image",
    description: "Increase resolution of images by 2x or 4x using AI",
    category: "Optimize"
  },
  remove_background: {
    slug: "remove-background",
    name: "Remove background",
    description: "Automatically remove image background with high accuracy using AI",
    category: "Optimize"
  },
  watermark_image: {
    slug: "watermark-image",
    name: "Watermark IMAGE",
    description: "Stamp image watermark over your pictures with custom positioning",
    category: "Security"
  },
  blur_face: {
    slug: "blur-face",
    name: "Blur face",
    description: "Detect and blur human faces in images automatically or with custom boxes",
    category: "Security"
  },
  html_to_image: {
    slug: "html-to-image",
    name: "HTML to IMAGE",
    description: "Capture webpage snapshots and convert web URLs to images",
    category: "Convert"
  }
};

function getMimeType(filename) {
  const ext = path.extname(filename).toLowerCase();
  switch (ext) {
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".png":
      return "image/png";
    case ".webp":
      return "image/webp";
    case ".gif":
      return "image/gif";
    case ".svg":
      return "image/svg+xml";
    case ".bmp":
      return "image/bmp";
    case ".tif":
    case ".tiff":
      return "image/tiff";
    default:
      return "application/octet-stream";
  }
}

async function prepareFileItem(item, defaultIndex = 0) {
  if (typeof item === "string") {
    const buf = await fs.readFile(item);
    const filename = path.basename(item);
    return {
      name: filename,
      data: buf,
      mime: getMimeType(filename)
    };
  }

  if (Buffer.isBuffer(item) || item instanceof Uint8Array) {
    const filename = `image_${defaultIndex + 1}.png`;
    return {
      name: filename,
      data: item,
      mime: getMimeType(filename)
    };
  }

  if (item && typeof item === "object") {
    let buf = item.data || item.buffer || item.file;
    if (typeof buf === "string" && !item.isRawString) {
      try {
        buf = await fs.readFile(buf);
      } catch {
        buf = Buffer.from(buf);
      }
    } else if (typeof buf === "string") {
      buf = Buffer.from(buf);
    }

    const filename = item.name || item.filename || `image_${defaultIndex + 1}.png`;
    return {
      name: filename,
      data: buf,
      mime: item.mime || getMimeType(filename),
      rotate: item.rotate
    };
  }

  throw new Error("Invalid file format provided");
}

export function getTools() {
  return Object.values(TOOL_CATALOG);
}

export async function executeTool(toolSlug, filesInput, options = {}) {
  const resolvedSlug = TOOL_CATALOG[toolSlug]?.slug || toolSlug;
  const pageUrl = `https://www.iloveimg.com/${resolvedSlug}`;

  const pageRes = await fetch(pageUrl, {
    headers: {
      "User-Agent": DEFAULT_USER_AGENT,
      "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
    }
  });

  if (!pageRes.ok) {
    throw new Error(`Failed to access tool page ${resolvedSlug}: HTTP ${pageRes.status}`);
  }

  const html = await pageRes.text();
  const configMatch = html.match(/var ilovepdfConfig = ({.*?});/s);
  const taskMatch = html.match(/ilovepdfConfig\.taskId\s*=\s*[\x27"]([a-zA-Z0-9]+)[\x27"]/);

  if (!configMatch || !taskMatch) {
    throw new Error(`Unable to extract tool configuration for ${resolvedSlug}`);
  }

  const config = JSON.parse(configMatch[1]);
  const taskId = taskMatch[1];
  const token = config.token;
  const servers = config.servers || [];

  if (servers.length === 0) {
    throw new Error("No available API servers provided by iLoveIMG");
  }

  const chosenServer = servers[Math.floor(Math.random() * servers.length)];
  const selectedServer = chosenServer.includes(".com") ? `https://${chosenServer}` : `https://${chosenServer}.${config.site || "iloveimg"}.com`;

  let uploadedFiles = [];

  if (config.tool === "htmlimage") {
    const targetUrl = typeof filesInput === "string" ? filesInput : options.url;
    if (!targetUrl) {
      throw new Error("Target website URL is required for HTML to image");
    }

    const ufd = new FormData();
    ufd.append("cloud_file", targetUrl);
    ufd.append("cloud_source", "public");
    ufd.append("task", taskId);
    ufd.append("v", "web.0");

    const upRes = await fetch(`${selectedServer}/v1/upload`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${token}`,
        "Accept": "application/json"
      },
      body: ufd
    });

    const upData = await upRes.json();
    if (!upRes.ok || !upData.server_filename) {
      throw new Error(`HTML Upload failed: ${JSON.stringify(upData)}`);
    }

    uploadedFiles.push({
      server_filename: upData.server_filename,
      filename: "website.html"
    });
  } else {
    const rawList = Array.isArray(filesInput) ? filesInput : [filesInput];
    const files = await Promise.all(rawList.map((f, i) => prepareFileItem(f, i)));

    if (files.length === 0) {
      throw new Error("At least one image file must be provided");
    }

    for (const file of files) {
      const uploadForm = new FormData();
      uploadForm.append("name", file.name);
      uploadForm.append("chunk", "0");
      uploadForm.append("chunks", "1");
      uploadForm.append("task", taskId);
      uploadForm.append("preview", "0");
      uploadForm.append("v", "web.0");
      uploadForm.append("file", new Blob([file.data], { type: file.mime }), file.name);

      const upRes = await fetch(`${selectedServer}/v1/upload`, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${token}`,
          "Accept": "application/json"
        },
        body: uploadForm
      });

      const upData = await upRes.json();
      if (!upRes.ok || !upData.server_filename) {
        throw new Error(`Upload failed for ${file.name}: ${JSON.stringify(upData)}`);
      }

      uploadedFiles.push({
        server_filename: upData.server_filename,
        filename: file.name,
        rotate: file.rotate
      });
    }
  }

  const mergedOptions = { ...(config.defaultOptions || {}), ...options };
  const procForm = new FormData();
  procForm.append("task", taskId);
  procForm.append("tool", config.tool);
  if (config.subtool) {
    procForm.append("subtool", config.subtool);
  }

  for (const [key, val] of Object.entries(mergedOptions)) {
    if (val !== null && val !== undefined && key !== "elements" && key !== "watermark" && key !== "elementArray") {
      procForm.append(key, typeof val === "boolean" ? (val ? "1" : "0") : String(val));
    }
  }

  uploadedFiles.forEach((file, index) => {
    procForm.append(`files[${index}][server_filename]`, file.server_filename);
    procForm.append(`files[${index}][filename]`, file.filename);
    if (file.rotate !== undefined && file.rotate !== null) {
      procForm.append(`files[${index}][rotate]`, String(file.rotate));
    }
  });

  if (config.tool === "blurfaceimage") {
    procForm.set("level", options.level || "recommended");

    let coords = options.coords || [];
    if (!coords || coords.length === 0) {
      try {
        const detectFd = new FormData();
        detectFd.append("task", taskId);
        detectFd.append("level", options.level || "recommended");
        detectFd.append("fileArray[0][server_filename]", uploadedFiles[0].server_filename);

        const detectRes = await fetch(`${selectedServer}/v1/detectfaces`, {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${token}`,
            "Accept": "application/json"
          },
          body: detectFd
        });

        const detectData = await detectRes.json();
        coords = detectData.data?.coordArray || [];
      } catch {
        coords = [];
      }
    }

    coords.forEach((coord, idx) => {
      procForm.append(`files[0][elementArray][${idx}][type]`, "blur");
      procForm.append(`files[0][elementArray][${idx}][x]`, String(coord.x));
      procForm.append(`files[0][elementArray][${idx}][y]`, String(coord.y));
      procForm.append(`files[0][elementArray][${idx}][width]`, String(coord.width));
      procForm.append(`files[0][elementArray][${idx}][height]`, String(coord.height));
    });
  }

  if (config.tool === "watermarkimage" && options.watermark) {
    const wmItem = await prepareFileItem(options.watermark, 99);
    const wmForm = new FormData();
    wmForm.append("name", wmItem.name);
    wmForm.append("chunk", "0");
    wmForm.append("chunks", "1");
    wmForm.append("task", taskId);
    wmForm.append("preview", "0");
    wmForm.append("v", "web.0");
    wmForm.append("file", new Blob([wmItem.data], { type: wmItem.mime }), wmItem.name);

    const wmUpRes = await fetch(`${selectedServer}/v1/upload`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${token}`,
        "Accept": "application/json"
      },
      body: wmForm
    });

    const wmUpData = await wmUpRes.json();
    if (wmUpRes.ok && wmUpData.server_filename) {
      procForm.append("elements[0][type]", "image");
      procForm.append("elements[0][server_filename]", wmUpData.server_filename);
      procForm.append("elements[0][x_pos_percent]", String(options.x_pos_percent ?? 10));
      procForm.append("elements[0][y_pos_percent]", String(options.y_pos_percent ?? 10));
      procForm.append("elements[0][width_percent]", String(options.width_percent ?? 30));
      procForm.append("elements[0][height_percent]", String(options.height_percent ?? 30));
      if (options.gravity) {
        procForm.append("elements[0][gravity]", String(options.gravity));
      }
    }
  }

  const procRes = await fetch(`${selectedServer}/v1/process`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${token}`,
      "Accept": "application/json",
      "Origin": "https://www.iloveimg.com",
      "Referer": pageUrl
    },
    body: procForm
  });

  const procData = await procRes.json();
  if (!procRes.ok || procData.status !== "TaskSuccess") {
    throw new Error(`Processing failed for ${resolvedSlug}: ${JSON.stringify(procData)}`);
  }

  const dlUrl = `${selectedServer}/v1/download/${taskId}`;
  const dlRes = await fetch(dlUrl, {
    headers: {
      "Authorization": `Bearer ${token}`
    }
  });

  if (!dlRes.ok) {
    throw new Error(`Download failed: HTTP ${dlRes.status}`);
  }

  const resultBuffer = Buffer.from(await dlRes.arrayBuffer());

  let outputExts = [];
  try {
    outputExts = JSON.parse(procData.output_extensions || "[]");
  } catch {
    outputExts = [procData.output_extensions];
  }

  return {
    success: true,
    tool: config.tool,
    subtool: config.subtool || null,
    task: taskId,
    server: selectedServer,
    filename: procData.download_filename,
    filesize: procData.filesize,
    outputFilesize: procData.output_filesize,
    outputExtensions: outputExts,
    timer: procData.timer,
    downloadUrl: dlUrl,
    data: resultBuffer
  };
}

export function compressImage(files, options = {}) {
  return executeTool("compress_image", files, {
    compression_level: "recommended",
    output_filename: "{filename}",
    packaged_filename: "iloveimg-compressed",
    ...options
  });
}

export function resizeImage(files, options = {}) {
  return executeTool("resize_image", files, {
    resize_mode: "pixels",
    maintain_ratio: true,
    output_filename: "{filename}_resized",
    packaged_filename: "iloveimg-resized",
    ...options
  });
}

export function cropImage(file, cropOptions = {}, options = {}) {
  return executeTool("crop_image", file, {
    x: 0,
    y: 0,
    width: 200,
    height: 200,
    output_filename: "{filename}_cropped",
    packaged_filename: "iloveimg-cropped",
    ...cropOptions,
    ...options
  });
}

export function convertToJpg(files, options = {}) {
  return executeTool("convert_to_jpg", files, {
    convert_to: "jpg",
    output_filename: "{filename}",
    packaged_filename: "iloveimg-converted",
    ...options
  });
}

export function convertFromJpg(files, format = "png", options = {}) {
  return executeTool("convert_from_jpg", files, {
    convert_to: format,
    output_filename: "{filename}",
    packaged_filename: "iloveimg-converted",
    ...options
  });
}

export function rotateImage(files, rotation = 90, options = {}) {
  const fileList = Array.isArray(files) ? files : [files];
  const prepared = fileList.map(item => {
    const obj = typeof item === "object" && !Buffer.isBuffer(item) ? item : { data: item };
    obj.rotate = rotation;
    return obj;
  });
  return executeTool("rotate_image", prepared, {
    output_filename: "{filename}_rotated",
    packaged_filename: "iloveimg-rotated",
    ...options
  });
}

export function upscaleImage(files, multiplier = 2, options = {}) {
  return executeTool("upscale_image", files, {
    multiplier: Number(multiplier),
    output_filename: "{filename}_upscaled",
    packaged_filename: "iloveimg-upscaled",
    ...options
  });
}

export function removeBackground(files, options = {}) {
  return executeTool("remove_background", files, {
    output_filename: "{filename}_nobg",
    packaged_filename: "iloveimg-background-removed",
    ...options
  });
}

export function blurFace(files, options = {}) {
  return executeTool("blur_face", files, {
    level: "recommended",
    output_filename: "{filename}_blurred",
    packaged_filename: "iloveimg-blurred",
    ...options
  });
}

export function watermarkImage(files, watermarkFile, options = {}) {
  return executeTool("watermark_image", files, {
    watermark: watermarkFile,
    x_pos_percent: 10,
    y_pos_percent: 10,
    width_percent: 30,
    height_percent: 30,
    output_filename: "{filename}_watermarked",
    packaged_filename: "iloveimg-watermarked",
    ...options
  });
}

export function htmlToImage(url, options = {}) {
  return executeTool("html_to_image", url, {
    url,
    output_filename: "{filename}",
    packaged_filename: "iloveimg-html",
    ...options
  });
}
