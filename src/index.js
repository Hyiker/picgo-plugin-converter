const sharp = require('sharp')
const path = require('path')

// Plugin configuration schema
const config = (ctx) => {
  let userConfig = ctx.getConfig('picgo-plugin-converter')
  if (!userConfig) {
    userConfig = {}
  }
  return [
    {
      name: 'format',
      type: 'list',
      alias: '目标格式（Target format）',
      default: userConfig.format || 'original',
      message: 'Select output format',
      choices: [
        { name: '不转换 (No conversion)', value: 'original' },
        { name: 'JPEG', value: 'jpeg' },
        { name: 'PNG', value: 'png' },
        { name: 'WebP', value: 'webp' }
      ]
    },
    {
      name: 'quality',
      type: 'input',
      alias: '压缩质量（Compression quality）(0-100)',
      default: userConfig.quality || '80',
      message: 'Compression quality (0-100)',
      validate: function (val) {
        if (val >= 0 && val <= 100) return true
        return 'Please enter a number between 0 and 100'
      }
    },
    {
      name: 'lossless',
      type: 'confirm',
      alias: 'Webp无损压缩（Lossless compression）',
      default: userConfig.lossless || false,
      message: 'Enable lossless compression for images? (May increase file size)'
    }
  ]
}

// Core handler function
const handle = async (ctx) => {
  // Get user configuration
  const userConfig = ctx.getConfig('picgo-plugin-converter') || {}
  const targetFormat = userConfig.format || 'original'
  const quality = parseInt(userConfig.quality) || 80
  const lossless = userConfig.lossless || false
  const VALID_INPUT_FORMATS = ['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.tiff']

  const output = ctx.output

  // Iterate over files to upload
  await Promise.all(output.map(async (item) => {
    // Simple format filter: only process images
    if (!item.buffer && !item.base64Image) return // Skip if no content
    const ext = path.extname(item.fileName).toLowerCase()
    // We only process common image formats for now
    if (!VALID_INPUT_FORMATS.includes(ext)) {
      ctx.log.warn(`File extension ${ext} is not supported for conversion. Skipping ${item.fileName}.`)
      return
    }

    try {
      // Instantiate sharp
      // PicGo's Transformer outputs a Buffer by default, but may also be base64
      let image = sharp(item.buffer || Buffer.from(item.base64Image, 'base64'))

      let finalFormat = targetFormat
      ctx.log.info(`[Convertor] Processing ${item.fileName}: target format = ${targetFormat}, quality = ${quality}`)

      // If 'original' is selected, keep original format; still specify format for compression
      if (finalFormat === 'original') {
        // sharp requires explicit format names, e.g., 'jpeg' not 'jpg'
        finalFormat = ext.replace('.', '')
        if (finalFormat === 'jpg') finalFormat = 'jpeg'
      }

      const options = {
        quality: quality
      }

      if (finalFormat === 'jpeg') {
        options.mozjpeg = true
      }

      if (finalFormat === 'webp' && lossless) {
        options.lossless = true
      }

      // Perform conversion and compression
      // sharp's toFormat supports setting quality
      // Note: PNG quality requires libvips support; recent sharp versions typically support it
      image = image.toFormat(finalFormat, options)

      // Export as Buffer
      const newBuffer = await image.toBuffer()

      // Update data in ctx.output
      item.buffer = newBuffer
      item.base64Image = null // Clear base64 to force buffer upload and avoid confusion

      // If format changed, update file extension
      if (targetFormat !== 'original') {
        const newExt = `.${targetFormat === 'jpeg' ? 'jpg' : targetFormat}`
        item.fileName = item.fileName.replace(path.extname(item.fileName), newExt)
        item.extname = newExt
        ctx.log.info(`[Convertor] Converted ${item.fileName} to ${newExt} with quality ${quality}`)
      }
    } catch (e) {
      ctx.log.error(`[Convertor] Error processing ${item.fileName}: ${e.message}`)
      // On error, skip processing and upload original, or choose to throw
    }
  }))

  return ctx
}

module.exports = (ctx) => {
  const register = () => {
    // Register in the 'beforeUploadPlugins' lifecycle
    // Intercepts after Transformer (post-file) and before Uploader (pre-upload)
    ctx.helper.beforeUploadPlugins.register('converter', {
      handle,
      config,
      name: '图片压缩与转换（Image compression and conversion）' // Friendly plugin name shown in the GUI
    })
  }
  return {
    register,
    config // Export config for PicGo GUI to generate settings menu
  }
}
