window.__ModuleLoader__.load({
  // Must equal package.json's name; a mismatch is refused and the card has no renderer.
  id: 'dsh-image-gen-plugin',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useLayoutEffect, useCallback, useId } = React;

    const useSyncExternalStore =
      typeof React.useSyncExternalStore === 'function'
        ? React.useSyncExternalStore
        : (_subscribe, getSnapshot) => getSnapshot();

    const NS = 'dsh-image-generation';
    const SECTION_ID = 'image-generation';

    const LOCALE_NS = 'dsh-image-generation';

    const BUILTIN_MODELS = [
      'gpt-image-2.6-flare',
      'gpt-image-2.6-sunburst',
      'gpt-image-2.5-flare',
      'gpt-image-2.5-flare-2026-09-08',
      'gpt-image-2.5-sunburst',
      'gpt-image-2.5-sunburst-2026-09-08',
      'gpt-image-2',
      'gpt-image-2-2026-04-21',
    ];
    const FORMATS = ['png', 'jpeg', 'webp', 'gif', 'svg'];
    const MODERATIONS = ['auto', 'low'];
    const BACKGROUNDS = ['auto', 'transparent', 'opaque'];
    const COMPLEXITIES = ['auto', 'low', 'medium', 'high'];
    const COUNTS = Array.from({ length: 10 }, (_, i) => i + 1);

    const NAME_TOKENS = ['{time}', '{prompt}', '{index}', '{uniq}'];
    const NAME_PRESETS = ['{time}-{prompt}', '{prompt}-{time}', '{time}', '{prompt}'];
    const THEMES = ['modern', 'minimal', 'classic'];
    const FLOW_PALETTES = [
      { id: 'rainbow', colors: ['#f43f5e', '#facc15', '#2dd4bf', '#7055f5'] },
      { id: 'amber', colors: ['#ff3f2f', '#11d8a0', '#b9dc2b', '#ff7a18'] },
      { id: 'ocean', colors: ['#0077ff', '#19b9ed', '#12ddc6', '#6bdc8c'] },
      { id: 'forest', colors: ['#7fbb26', '#25b359', '#12a681', '#d9cf30'] },
      { id: 'berry', colors: ['#f43f6f', '#ff6850', '#d645cf', '#ffb43b'] },
      { id: 'illusion', colors: ['#6d28d9', '#a855f7', '#4f46e5', '#e879f9'] },
    ];
    // Appearance is a browser preference, independent of the Host's generation defaults.
    function appearancePreference(key, options) {
      const read = () => {
        try {
          const stored = globalThis.localStorage?.getItem(key);
          if (options.includes(stored)) return stored;
        } catch { /* Storage can be disabled. */ }
        return options[0];
      };
      let value = read();
      const listeners = new Set();
      const set = (next, persist = true) => {
        if (value === next || !options.includes(next)) return;
        value = next;
        if (persist) {
          try { globalThis.localStorage?.setItem(key, next); } catch { /* Still applies in memory. */ }
        }
        for (const listener of [...listeners]) listener();
      };
      return {
        key, set, sync: () => set(read(), false), getSnapshot: () => value,
        subscribe(listener) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      };
    }
    const themeStore = appearancePreference('dsh-image-gen-plugin.theme', THEMES);
    const flowPaletteStore = appearancePreference('dsh-image-gen-plugin.flow-palette', FLOW_PALETTES.map(({ id }) => id));
    const usePluginTheme = () => useSyncExternalStore(themeStore.subscribe, themeStore.getSnapshot);
    const useFlowPalette = () => useSyncExternalStore(flowPaletteStore.subscribe, flowPaletteStore.getSnapshot);
    const RESOLUTION_PRESETS = [
      'auto',
      '1024x1024',
      '1536x1024',
      '1024x1536',
      '2048x2048',
      '2560x1440',
      '1440x2560',
      '3840x2160',
      '2160x3840',
    ];
    const FIELDS = [
      'apiUrl',
      'secret',
      'model',
      'count',
      'outputFormat',
      'outputCompression',
      'background',
      'moderation',
      'complexity',
      'safetyIdentifier',
      'user',
      'defaultResolution',
      'maxEdge',
      'outputDir',
      'fileNameFormat',
      'requestTimeoutSec',
      'sendsModeration',
      'sendsOutputCompression',
      'sendsComplexity',
    ];
    const CONNECTION_LABELS = { apiUrl: 'labelApiUrl', secret: 'labelApiKey', model: 'labelModel' };

    const EN = {
      section: 'Image generation',
      title: 'Image generation',
      summary: 'Output defaults',
      countSummary: '{n} images',
      singleImage: '1 image',
      labelModel: 'Model',
      hintModel: 'Choose a GPT Image preset or enter the exact model ID from your provider.',
      versions: 'Dated versions',
      labelApiUrl: 'API URL',
      hintApiUrl: 'OpenAI-compatible base URL, without /images/generations.',
      labelApiKey: 'API key',
      hintApiKey: 'Stored in this profile and sent to this endpoint as a Bearer token.',
      showKey: 'Show',
      hideKey: 'Hide',
      sectionConnection: 'Connection',
      sectionDefaults: 'Defaults',
      sectionFiles: 'Files',
      sectionAdvanced: 'Advanced',
      sectionTheme: 'Theme settings',
      labelTheme: 'Display theme',
      hintTheme: 'Changes apply immediately in this browser. No need to save.',
      theme_modern: 'Modern',
      themeInfo_modern: 'Default look, with animated glass while generating.',
      theme_minimal: 'Minimal',
      themeInfo_minimal: 'Shows the generation status and prompt without animation.',
      theme_classic: 'Classic',
      themeInfo_classic: 'The gray look of 1.2.4, with the modern generation animation.',
      hintDefaults: 'A size, format or other option specified in a request overrides its default here.',
      labelFlowPalette: 'Generation animation',
      hintFlowPalette: 'Choose glass colors for the Modern and Classic themes.',
      palette_rainbow: 'Rainbow',
      palette_amber: 'Amber',
      palette_ocean: 'Seafoam',
      palette_forest: 'Forest',
      palette_berry: 'Berry',
      palette_illusion: 'Illusion',
      labelCount: 'Count',
      labelFormat: 'Output format',
      hintFormat: 'GIF and SVG require GPT Image 2.6. SVG supports one image and no source images.',
      labelCompression: 'Compression',
      compressionFormats: 'JPEG and WebP only',
      notSent: 'Disabled in request fields',
      labelBackground: 'Background',
      hintBackground: 'Transparency requires PNG or WebP.',
      auto: 'Auto',
      transparent: 'Transparent',
      opaque: 'Opaque',
      low: 'Low',
      medium: 'Medium',
      high: 'High',
      labelModeration: 'Moderation',
      hintModeration: 'Only Low is sent explicitly.',
      labelComplexity: 'Complexity',
      hintComplexity: 'Planning effort for GPT Image 2.6. Auto uses the model default (High).',
      labelSafetyIdentifier: 'Safety identifier',
      hintSafetyIdentifier: 'Use a stable, hashed end-user ID of up to 128 characters.',
      labelUser: 'User',
      hintUser: 'Legacy gateways only. A safety identifier takes priority.',
      labelOutputDir: 'Output directory',
      hintOutputDir: 'Used when no location is specified. Relative paths start in the session workspace. Leave blank to use the workspace or, if unavailable, the plugin folder.',
      outputDirPlaceholder: 'leave empty for the session workspace',
      labelFileName: 'File name',
      hintFileName: 'Existing files are never overwritten. A number is added if the name is taken.',
      templates: 'Use a template',
      appendToken: 'Append a variable',
      time: 'Time',
      prompt: 'Prompt',
      index: 'Batch number',
      uniq: 'Unique ID',
      nameExample: 'Example',
      samplePrompt: 'sunset',
      fileNamePlaceholder: '{time}-{prompt}',
      labelTimeout: 'Timeout',
      hintTimeout: 'Includes retries. Minimum 30 seconds.',
      seconds: 'sec',
      labelResolution: 'Default size',
      hintResolution: 'Use multiples of 16, at most 3:1 and 655,360–8,294,400 pixels. GIF has no pixel minimum.',
      labelMaxEdge: 'Size cap per side',
      hintMaxEdge: 'Model default: 3840 px.',
      resolutionPlaceholder: 'WxH, e.g. 1536x864',
      resolutionAuto: 'Auto size',
      sizeFormatError: 'Write the size as WIDTHxHEIGHT, for example 1536x864, or leave it empty for auto.',
      sizeStepError: 'Each side must be a multiple of 16.',
      sizeCapError: 'The longest edge must stay at or below {cap}.',
      sizeRatioError: 'The endpoint refuses a ratio wider than 3:1.',
      sizeFloorError: 'The endpoint needs at least {min} pixels.',
      sizeCeilingError: 'The endpoint accepts at most {max} pixels; a 3840 square is over that, 2880x2880 is the largest square.',
      countError: 'Choose a count between 1 and 10.',
      svgCountError: 'SVG requires a count of 1.',
      backgroundError: 'Transparent backgrounds require PNG or WebP. Change the format or the background.',
      identifierError: 'The safety identifier cannot exceed 128 characters.',
      edgeError: 'The side limit must be an integer of at least 16.',
      timeoutError: 'Enter a timeout between 30 and 2,147,483 seconds.',
      optionError: 'Select a supported value for {field}.',
      labelCompatibility: 'Request fields',
      toggleModeration: 'Send moderation',
      toggleCompression: 'Send output_compression',
      toggleComplexity: 'Send complexity',
      hintCompatibility: 'Turn off fields your gateway does not accept. Older models may reject complexity.',
      unsaved: 'Unsaved changes',
      discard: 'Discard unsaved changes and reload?',
      confirmReload: 'Discard and reload',
      cancel: 'Cancel',
      connectionNeeded: 'Set the {field} before generating images.',
      fix: 'Go to {section}',
      save: 'Save',
      saving: 'Saving...',
      reload: 'Reload',
      backToConfig: 'Back to configuration',
      saved: 'Saved',
      conflict: 'Settings changed elsewhere. The latest settings were loaded. Reapply your changes before saving.',
      loading: 'Loading settings...',
      unavailable: 'The settings API is not reachable from this page, so the plugin config in cordis.patch.yml stays in charge.',
      noSettingsApi: 'This page cannot reach the settings API, so the form cannot load.',
      missing: 'This plugin has no configuration entry in the active profile.',
      readOnly: 'This profile is read-only, so the form cannot be saved.',
      cardTitle: 'Image generation',
      running: 'Generating…',
      expandPrompt: 'Show prompt',
      collapsePrompt: 'Hide prompt',
      livePrompt: 'Prompt',
      receivedChars: '{n} characters received',
      expandParams: 'Parameters',
      paramResolution: 'Size',
      paramQuality: 'Quality',
      paramFormat: 'Format',
      paramComplexity: 'Complexity',
      paramCount: 'Count',
      paramBackground: 'Background',
      paramFrames: 'Frames',
      paramFrameDuration: 'Frame duration',
      paramLocation: 'Location',
      paramFiles: 'Files written',
      paramImages: 'Source images',
      paramMask: 'Mask',
      paramMarkup: 'Markup',
      imageAlt: 'Generated image',
      generationFailed: 'Generation failed',
      cancelled: 'Cancelled',
      interrupted: 'Interrupted',
      timedOut: 'Generation timed out',
      saveFailed: 'Image save failed',
      noErrorDetails: 'No error details were provided.',
      defaultSize: 'Use settings default',
      emptyResult: 'No images returned',
      missingPath: 'This record has no absolute path to the original image.',
      previewLoading: 'Loading preview…',
      previewSlow: 'Loading slowly. You can retry.',
      previewFailed: 'Preview temporarily unavailable',
      openFile: 'Open in sidebar',
      noSidebar: 'Sidebar preview is unavailable here.',
      openFolder: 'Open folder',
      openingFolder: 'Opening folder…',
      folderUnavailable: 'This host cannot open folders. You can copy the path instead.',
      folderFailed: 'Could not show the image in its folder. Check the path or try again.',
      retry: 'Retry',
      copyPath: 'Copy path',
      copied: 'Path copied',
      copyManually: 'Select the path below to copy it.',
      cardFailed: 'This card could not be drawn',
    };

    const ZH = {
      section: '图片生成',
      title: '图片生成',
      summary: '默认输出',
      countSummary: '{n} 张图片',
      singleImage: '1 张图片',
      labelModel: '模型',
      hintModel: '选择 GPT Image 预设，或直接输入服务商提供的模型 ID。',
      versions: '历史版本',
      labelApiUrl: 'API 地址',
      hintApiUrl: '填写兼容 OpenAI 的接口基地址，无需加上 /images/generations。',
      labelApiKey: 'API 密钥',
      hintApiKey: '保存在本机配置中，请求时作为 Bearer 令牌发送至上述接口。',
      showKey: '显示',
      hideKey: '隐藏',
      sectionConnection: '模型连接',
      sectionDefaults: '默认参数',
      sectionFiles: '文件保存',
      sectionAdvanced: '高级设置',
      sectionTheme: '主题设置',
      labelTheme: '显示主题',
      hintTheme: '切换立即生效，仅保存在当前浏览器，无需点击「保存」。',
      theme_modern: '现代',
      themeInfo_modern: '默认现代风格，生成时展示毛玻璃动效。',
      theme_minimal: '简约',
      themeInfo_minimal: '生成时保留状态和提示词，不显示动画。',
      theme_classic: '经典',
      themeInfo_classic: '沿用 1.2.4 的灰色外观，保留现代毛玻璃动效。',
      hintDefaults: '只在调用未指定相应参数时使用这些默认值。',
      labelFlowPalette: '生成动效',
      hintFlowPalette: '为「现代」和「经典」主题选择毛玻璃配色。',
      palette_rainbow: '彩虹',
      palette_amber: '琥珀',
      palette_ocean: '海盐',
      palette_forest: '森林',
      palette_berry: '莓果',
      palette_illusion: '幻觉',
      labelCount: '数量',
      labelFormat: '输出格式',
      hintFormat: 'GIF 和 SVG 需要 GPT Image 2.6。SVG 仅支持单张生成，不能带源图。',
      labelCompression: '压缩率',
      compressionFormats: '仅 JPEG 和 WebP 可用',
      notSent: '已在「请求字段」中关闭',
      labelBackground: '背景',
      hintBackground: '透明背景仅支持 PNG 和 WebP。',
      auto: '自动',
      transparent: '透明',
      opaque: '不透明',
      low: '低',
      medium: '中',
      high: '高',
      labelModeration: '内容审查',
      hintModeration: '仅选择「低」时发送该字段。',
      labelComplexity: '构图复杂度',
      hintComplexity: 'GPT Image 2.6 的构图规划量，自动沿用模型默认值（高）。',
      labelSafetyIdentifier: '安全标识',
      hintSafetyIdentifier: '稳定的终端用户标识，建议先做哈希，最长 128 字符。',
      labelUser: '用户标识',
      hintUser: '仅用于兼容旧网关，优先使用安全标识。',
      labelOutputDir: '输出目录',
      hintOutputDir: '未指定保存位置时使用该目录。相对路径从会话工作区算起。留空则优先使用会话工作区，其次是插件目录。',
      outputDirPlaceholder: '留空使用会话工作区',
      labelFileName: '文件名',
      hintFileName: '遇到同名文件会自动追加数字，不会覆盖原图。',
      templates: '套用模板',
      appendToken: '追加变量',
      time: '时间',
      prompt: '提示词',
      index: '序号',
      uniq: '唯一标识',
      nameExample: '文件名示例',
      samplePrompt: '日落',
      fileNamePlaceholder: '{time}-{prompt}',
      labelTimeout: '超时',
      hintTimeout: '包含重试等待时间，最少 30 秒。',
      seconds: '秒',
      labelResolution: '默认尺寸',
      hintResolution: '宽高须为 16 的倍数，比例不超过 3:1，总像素 655,360–8,294,400。GIF 不限最低像素数。',
      labelMaxEdge: '最长边上限',
      hintMaxEdge: '模型默认上限为 3840 px。',
      resolutionPlaceholder: '宽x高，如 1536x864',
      resolutionAuto: '智能比例',
      sizeFormatError: '尺寸写成 宽x高，例如 1536x864；留空表示 auto。',
      sizeStepError: '每条边都必须是 16 的倍数。',
      sizeCapError: '最长边不能超过 {cap}。',
      sizeRatioError: '接口不接受超过 3:1 的比例。',
      sizeFloorError: '接口要求至少 {min} 像素。',
      sizeCeilingError: '接口最多接受 {max} 像素；3840 的正方形超了，最大的正方形是 2880x2880。',
      countError: '请选择 1 到 10 张图片。',
      svgCountError: 'SVG 只能生成一张图片，请将数量改为 1。',
      backgroundError: '透明背景只支持 PNG 或 WebP，请更改输出格式或背景。',
      identifierError: '安全标识不能超过 128 个字符。',
      edgeError: '最长边上限须为不小于 16 的整数。',
      timeoutError: '超时须在 30 到 2,147,483 秒之间。',
      optionError: '请为「{field}」选择支持的值。',
      labelCompatibility: '请求字段',
      toggleModeration: '发送 moderation',
      toggleCompression: '发送 output_compression',
      toggleComplexity: '发送 complexity',
      hintCompatibility: '关闭网关不支持的字段。部分旧模型不接受 complexity。',
      unsaved: '有未保存的修改',
      discard: '放弃未保存的修改并重新读取？',
      confirmReload: '放弃并重新读取',
      cancel: '取消',
      connectionNeeded: '生成图片前，请先填写{field}。',
      fix: '前往「{section}」',
      save: '保存',
      saving: '保存中...',
      reload: '重新读取',
      backToConfig: '返回配置',
      saved: '已保存',
      conflict: '设置已在别处改动，已重新读取。请重新填写本次修改后再保存。',
      loading: '正在读取设置...',
      unavailable: '当前页面访问不到设置 API，请直接改 cordis.patch.yml 里的插件配置。',
      noSettingsApi: '这个页面取不到设置 API，表单无法加载。',
      missing: '当前配置里没有这个插件的配置项。',
      readOnly: '当前配置为只读，表单无法保存。',
      cardTitle: '图片生成',
      running: '生成中…',
      expandPrompt: '展开提示词',
      collapsePrompt: '收起提示词',
      livePrompt: '提示词',
      receivedChars: '已收 {n} 字',
      expandParams: '参数',
      paramResolution: '尺寸',
      paramQuality: '画质',
      paramFormat: '格式',
      paramComplexity: '复杂度',
      paramCount: '张数',
      paramBackground: '背景',
      paramFrames: '帧数',
      paramFrameDuration: '帧间隔',
      paramLocation: '位置',
      paramFiles: '写盘文件',
      paramImages: '源图',
      paramMask: '蒙版',
      paramMarkup: '标注图',
      imageAlt: '生成的图片',
      generationFailed: '生成失败',
      cancelled: '已取消',
      interrupted: '已中断',
      timedOut: '生成超时',
      saveFailed: '图片保存失败',
      noErrorDetails: '未提供错误详情。',
      defaultSize: '使用设置默认值',
      emptyResult: '未返回图片',
      missingPath: '旧记录缺少原图路径，无法定位',
      previewLoading: '正在加载预览…',
      previewSlow: '加载较慢，可重试',
      previewFailed: '预览暂不可用',
      openFile: '在侧栏打开',
      noSidebar: '当前无法使用侧栏预览',
      openFolder: '打开文件夹',
      openingFolder: '正在打开文件夹…',
      folderUnavailable: '当前主机无法打开文件夹，可复制路径后手动打开。',
      folderFailed: '无法在文件夹中定位图片，请检查路径或重试。',
      retry: '重试',
      copyPath: '复制路径',
      copied: '已复制路径',
      copyManually: '请选中下方路径手动复制',
      cardFailed: '这张卡片渲染失败',
    };

    function useLanguage() {
      const [, bump] = useState(0);
      useEffect(() => {
        if (!localeStore.source) return undefined;
        return localeStore.subscribe(() => bump((value) => value + 1));
      }, []);

      return t;
    }

    const localeStore = {
      source: null,
      listeners: new Set(),
      subscribe(listener) {
        localeStore.listeners.add(listener);
        return () => localeStore.listeners.delete(listener);
      },
    };

    let localeReader = () => '';

    const activeLocale = (localeService) => {
      try {
        const snapshot = localeService?.getSnapshot?.();
        return snapshot?.active ?? snapshot?.locale ?? '';
      } catch {
        return '';
      }
    };

    const t = (key) => {
      const active = String(localeReader() ?? '');
      const table = active.toLowerCase().startsWith('zh') ? ZH : EN;
      return table[key] ?? EN[key] ?? key;
    };

    const TOKENS = {
      text: 'var(--dsw-alias-label-primary, currentColor)',
      muted: 'var(--dsw-alias-label-secondary, color-mix(in srgb, currentColor 62%, transparent))',
      border: 'var(--dsw-alias-border-l1, color-mix(in srgb, currentColor 18%, transparent))',
      surface: 'var(--dsw-alias-bg-layer-1, color-mix(in srgb, currentColor 5%, transparent))',
      input: 'var(--dsw-alias-bg-base, transparent)',
      accent: 'var(--dsw-alias-brand-primary, currentColor)',
      danger: 'var(--dsw-alias-state-error-primary, currentColor)',
    };

    const ICONS = {
      connection: 'M14 4v6m-4-6v6M6 10h12v1a6 6 0 0 1-12 0zM12 17v4',
      defaults: 'M3 7h4m4 0h10M3 17h10m4 0h4M7 4v6h4V4zM13 14v6h4v-6z',
      files: 'M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 10h18',
      advanced: 'M8 8l-5 4 5 4m8-8 5 4-5 4m-2-12-4 16',
      theme: 'M12 3a9 9 0 1 0 9 9c0-1.7-1-2.5-2.5-2.5H17a2 2 0 0 1-2-2c0-.8.5-1.4.5-2.1C15.5 4 14 3 12 3zM7.5 10h.01M11 7h.01M7.5 14h.01M11 17h.01',
      model: 'M12 2 2 7l10 5 10-5zM2 12l10 5 10-5M2 17l10 5 10-5',
      link: 'M9 15l6-6m-5 0 4-4a4 4 0 0 1 6 6l-4 4m-2 0-4 4a4 4 0 0 1-6-6l4-4',
      key: 'M14 13a5.5 5.5 0 1 0-3-3l-8 8v3h4v-3h3v-2zM17 7h.01',
      image: 'M13 4H6a3 3 0 0 0-3 3v11a3 3 0 0 0 3 3h12a3 3 0 0 0 3-3v-7M3 17l6-6 5 5 2-2 5 5M18 2l1.2 3.8L23 7l-3.8 1.2L18 12l-1.2-3.8L13 7l3.8-1.2z',
      file: 'M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5M9 13h6m-6 4h4',
      arrow: 'm9 6 6 6-6 6',
      open: 'M6 18 18 6M7 6h11v11',
      reload: 'M4 10a8 8 0 1 1 1 7M4 4v6h6',
      check: 'M4 12l5 5L20 6',
      error: 'M12 8v5m0 3h.01M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0',
      stop: 'M9 9h6v6H9zM21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0',
      prompt: 'M4 5h16M4 10h11M4 15h16M4 20h8',
      plus: 'M12 5v14M5 12h14',
    };

    function icon(name, size = 16) {
      return h('svg', {
        className: `ig-icon ig-${name}`, viewBox: '0 0 24 24', width: size, height: size,
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true, focusable: false,
      }, h('path', { d: ICONS[name] }));
    }

    // The two slots may mount independently (including in a second document). Keep their
    // styles local to React's lifetime and never style host inputs or other tool cards.
    const SHARED_MOTION = '.dsh-ig:not(:where(.ig-card[data-ig-theme=minimal]))';
    const SHARED_CSS = `
      .dsh-ig {
        --ig-ink: ${TOKENS.text}; --ig-muted: ${TOKENS.muted}; --ig-border: ${TOKENS.border};
        --ig-bg: ${TOKENS.input}; --ig-layer: ${TOKENS.surface}; --ig-brand: ${TOKENS.accent};
        --ig-danger: ${TOKENS.danger}; --ig-success: var(--dsw-alias-state-success-primary, var(--ig-brand));
        --ig-danger-ink: color-mix(in srgb, var(--ig-danger) 82%, var(--ig-ink));
        --ig-highlight: var(--dsw-alias-link, var(--ig-brand));
        --ig-accent: color-mix(in srgb, var(--ig-highlight) 76%, var(--ig-ink));
        --ig-tint: color-mix(in srgb, var(--ig-highlight) 9%, transparent);
        --ig-wash: color-mix(in srgb, var(--ig-ink) 4%, transparent);
        --ig-control-border: var(--dsw-alias-border-l2, var(--ig-border));
        --ig-footer-bg: var(--dsw-alias-bg-layer-2, var(--ig-bg));
        --ig-ease: cubic-bezier(.2,.75,.24,1);
        min-width: 0; max-width: 100%; font-size: 13px; line-height: 1.5; color: var(--ig-ink);
        overflow-wrap: anywhere; text-align: start;
      }
      /* Match the 1.2.4 neutral surfaces and borders, including on hosts that renamed these aliases. */
      .dsh-ig[data-ig-theme=classic] {
        --ig-ink: var(--dsw-alias-text-primary, ${TOKENS.text});
        --ig-muted: var(--dsw-alias-text-secondary, ${TOKENS.muted});
        --ig-border: var(--dsw-alias-border-secondary, color-mix(in srgb, var(--ig-ink) 18%, transparent));
        --ig-layer: var(--dsw-alias-bg-elevated, color-mix(in srgb, var(--ig-ink) 5%, var(--ig-bg)));
        --ig-highlight: var(--ig-ink);
        --ig-control-border: var(--ig-border);
        --ig-footer-bg: var(--ig-layer);
      }
      .dsh-ig, .dsh-ig * { box-sizing: border-box; }
      .dsh-ig :is(button, input, select) { font: inherit; color: inherit; min-width: 0; margin: 0; }
      .dsh-ig button {
        display: inline-flex; align-items: center; justify-content: center; gap: 6px; max-width: 100%;
        background: transparent; border: 0; border-radius: 8px; padding: 0; cursor: pointer; overflow-wrap: anywhere;
      }
      .dsh-ig :is(button, input, select):disabled, .dsh-ig button[aria-disabled=true] { opacity: .52; cursor: default; }
      .dsh-ig :is(button, input, select, [tabindex]):focus-visible { outline: 2px solid var(--ig-brand); outline-offset: 2px; }
      .dsh-ig .ig-icon { display: block; flex: none; }
      .dsh-ig .ig-note { font-size: 12px; line-height: 1.55; color: var(--ig-muted); }
      .dsh-ig .ig-input {
        width: 100%; min-height: 36px; padding: 7px 10px; border: 1px solid var(--ig-control-border);
        border-radius: 9px; color: var(--ig-ink); background: var(--ig-bg);
      }
      .dsh-ig[data-ig-theme=classic] .ig-input { border-radius: 6px; corner-shape: round; }
      .dsh-ig .ig-input::placeholder { color: var(--ig-muted); opacity: .82; }
      .dsh-ig .ig-input:hover:not(:disabled) { border-color: color-mix(in srgb, var(--ig-ink) 30%, transparent); }
      .dsh-ig .ig-input:focus { border-color: var(--ig-highlight); box-shadow: 0 0 0 3px var(--ig-tint); outline: none; }
      .dsh-ig .ig-input[aria-invalid=true] { border-color: var(--ig-danger); }
      .dsh-ig .ig-progress { height: 3px; border-radius: 4px; overflow: hidden; background: var(--ig-tint); }
      .dsh-ig .ig-progress::before {
        content: ''; display: block; height: 100%; width: 38%; border-radius: inherit;
        background: linear-gradient(90deg, transparent, var(--ig-brand), transparent); transform: translateX(80%);
      }
      .dsh-ig [aria-expanded=true] > .ig-arrow { transform: rotate(90deg); }
      @keyframes dsh-ig-enter { from { opacity: 0; transform: translateY(5px); } }
      @keyframes dsh-ig-scan { from { transform: translateX(-105%); } to { transform: translateX(270%); } }
      @keyframes dsh-ig-draw { from { stroke-dashoffset: 26; } }
      @media (prefers-reduced-motion: no-preference) {
        ${SHARED_MOTION} .ig-progress::before { animation: dsh-ig-scan 1.85s ease-in-out infinite; }
        ${SHARED_MOTION} :is(button, .ig-input, .ig-switch input) {
          transition: background-color .18s, color .18s, border-color .18s, box-shadow .18s, transform .16s var(--ig-ease);
        }
        ${SHARED_MOTION} button:enabled:not([aria-disabled=true]):active { transform: scale(.975); }
        ${SHARED_MOTION} .ig-arrow { transition: transform .22s var(--ig-ease); }
        ${SHARED_MOTION} .ig-check { stroke-dasharray: 26; animation: dsh-ig-draw .36s var(--ig-ease); }
      }
      @media (forced-colors: active) {
        .dsh-ig .ig-input:focus, .dsh-ig :is([aria-selected=true], [aria-pressed=true]) { outline: 2px solid Highlight; }
      }
    `;

    const SETTINGS_CSS = `
      .dsh-ig.ig-settings { container: ig-settings / inline-size; width: 100%; max-width: 680px; padding: 2px 2px 12px; }
      .ig-settings .ig-header {
        display: flex; align-items: center; justify-content: space-between; gap: 12px;
        min-height: 80px; margin: 0 0 12px; padding: 4px 0;
      }
      .ig-settings h2 { margin: 0 0 5px; color: var(--ig-ink); font: inherit; font-size: 19px; font-weight: 650; line-height: 1.35; }
      .ig-settings .ig-summary { display: flex; align-items: center; gap: 2px 8px; flex-wrap: wrap; color: var(--ig-muted); font-size: 12px; }
      .ig-settings .ig-summary strong { font-weight: 500; font-variant-numeric: tabular-nums; }
      .ig-settings .ig-summary strong + strong::before { content: '·'; margin-inline-end: 8px; }
      .ig-settings .ig-prints { flex: none; display: grid; place-items: center; position: relative; width: 124px; height: 76px; }
      .ig-settings .ig-prints::before {
        content: ''; position: absolute; inset: 0; background: radial-gradient(var(--ig-accent) 1px, transparent 1px) center / 8px 8px;
        opacity: .35; mask-image: radial-gradient(ellipse, currentColor 18%, transparent 75%);
      }
      .ig-settings :is(.ig-print, .ig-back-print) {
        grid-area: 1 / 1; border-radius: 7px; background-color: var(--ig-bg); outline: 1px solid var(--ig-border);
        box-shadow: 0 5px 10px color-mix(in srgb, var(--ig-ink) 9%, transparent);
      }
      .ig-settings .ig-back-print {
        width: 60px; height: 46px; transform: translate(-10px,-3px) rotate(-13deg); border: 3px solid var(--ig-bg);
        background-image: linear-gradient(140deg, var(--dsw-alias-state-warn-primary), var(--dsw-alias-state-error-primary));
      }
      .ig-settings .ig-print {
        transform: translate(8px,4px) rotate(8deg); color: var(--ig-accent); overflow: hidden; border: 3px solid var(--ig-bg);
        background-image: linear-gradient(160deg, color-mix(in srgb, var(--ig-highlight) 26%, transparent), transparent);
      }
      .ig-settings .ig-spark { position: absolute; right: 10px; top: 3px; color: var(--ig-accent); }
      .ig-settings[data-ig-theme=classic] .ig-prints { filter: grayscale(1); }
      .ig-settings .ig-tabs {
        position: relative; isolation: isolate; display: grid; grid-template-columns: repeat(var(--ig-tab-count),minmax(0,1fr));
        border-radius: 12px; background: var(--ig-wash); padding: 4px; margin-bottom: 20px;
      }
      .ig-settings .ig-track {
        position: absolute; z-index: -1; inset: 4px auto 4px 4px; width: calc((100% - 8px)/var(--ig-tab-count)); border-radius: 9px;
        background: var(--ig-layer); box-shadow: 0 1px 4px color-mix(in srgb, var(--ig-ink) 10%, transparent), inset 0 0 0 1px var(--ig-border);
      }
      .ig-settings [role=tab] { color: var(--ig-muted); min-height: 34px; font-weight: 500; padding: 6px 4px; }
      .ig-settings [role=tab]:hover { color: var(--ig-ink); }
      .ig-settings [role=tab][aria-selected=true] { color: var(--ig-accent); font-weight: 600; }
      .ig-settings .ig-dot { width: 6px; height: 6px; border-radius: 50%; corner-shape: round; background: var(--ig-danger); flex: none; }
      .ig-settings .ig-form { min-width: 0; padding: 0; margin: 0; border: 0; }
      .ig-settings .ig-form :is(button,input,select) { scroll-margin-block: 12px 122px; }
      .ig-settings .ig-panel:not([hidden]) { display: grid; gap: 18px; grid-template-columns: minmax(0,1fr); }
      .ig-settings .ig-panel[hidden] { display: none; }
      .ig-settings .ig-pair { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 16px; }
      .ig-settings .ig-row { display: flex; flex-direction: column; align-items: stretch; min-width: 0; gap: 6px; }
      .ig-settings .ig-label { font-size: 13px; font-weight: 600; color: var(--ig-ink); }
      .ig-settings .ig-control { position: relative; display: flex; align-items: center; min-width: 0; }
      .ig-settings .ig-control > .ig-icon { position: absolute; left: 11px; color: var(--ig-muted); pointer-events: none; }
      .ig-settings .ig-control:focus-within > .ig-icon { color: var(--ig-accent); }
      .ig-settings .ig-control .ig-icon + input { padding-left: 35px; }
      .ig-settings input[name=secret] { padding-right: 74px; }
      .ig-settings .ig-reveal, .ig-settings .ig-unit { position: absolute; right: 5px; padding: 4px 8px; font-size: 12px; color: var(--ig-muted); }
      .ig-settings .ig-unit { pointer-events: none; }
      .ig-settings .ig-reveal:hover { background: var(--ig-wash); color: var(--ig-ink); }
      .ig-settings input[type=number] { padding-right: 40px; }
      .ig-settings .ig-chips { display: flex; flex-wrap: wrap; gap: 6px; }
      .ig-settings .ig-appearance { display: grid; gap: 18px; }
      .ig-settings .ig-theme-options { margin: 0; padding: 0; border: 0; min-width: 0; }
      .ig-settings .ig-theme-options legend { margin-bottom: 4px; padding: 0; }
      .ig-settings .ig-theme-list { display: grid; gap: 6px; margin-top: 10px; }
      .ig-settings .ig-theme-option {
        display: flex; align-items: center; gap: 10px; border: 1px solid var(--ig-border);
        border-radius: 9px; padding: 8px 12px; background: var(--ig-layer); cursor: pointer;
      }
      .ig-settings .ig-theme-option:hover { border-color: var(--ig-highlight); }
      .ig-settings .ig-theme-option:has(input:checked) { border-color: var(--ig-highlight); background: var(--ig-tint); }
      .ig-settings .ig-theme-option input { flex: none; accent-color: var(--ig-brand); }
      .ig-settings .ig-theme-option :is(.ig-label, .ig-note) { display: block; }
      .ig-settings .ig-swatch { gap: 7px; padding: 5px 10px 5px 6px; min-height: 31px; border: 1px solid var(--ig-border); background-color: var(--ig-layer); }
      .ig-settings .ig-swatch:hover, .ig-settings .ig-swatch[aria-pressed=true] {
        border-color: color-mix(in srgb, var(--ig-highlight) 55%, transparent);
        background-color: var(--ig-tint);
      }
      .ig-settings .ig-swatch[aria-pressed=true] { font-weight: 600; box-shadow: inset 0 0 0 .5px var(--ig-highlight); }
      .ig-settings .ig-swatch-color { width: 28px; height: 18px; border-radius: 5px; box-shadow: inset 0 0 0 1px var(--ig-border); }
      .ig-settings .ig-chip {
        font-size: 12px; font-weight: 500; padding: 4px 9px; min-height: 29px; line-height: 1.4;
        border: 1px solid var(--ig-border); color: var(--ig-ink); background-color: var(--ig-layer);
      }
      .ig-settings .ig-chip:hover:enabled, .ig-settings .ig-chip[aria-pressed=true] {
        border-color: color-mix(in srgb, var(--ig-highlight) 55%, transparent); color: var(--ig-accent); background-color: var(--ig-tint);
      }
      .ig-settings .ig-chip[aria-pressed=true] { font-weight: 600; box-shadow: inset 0 0 0 .5px var(--ig-highlight); }
      .ig-settings .ig-models { display: flex; align-items: center; flex-wrap: wrap; gap: 5px 10px; }
      .ig-settings details[open] { flex-basis: 100%; }
      .ig-settings summary {
        display: inline-flex; align-items: center; gap: 3px; padding: 4px 0; font-size: 12px; cursor: pointer;
        color: var(--ig-muted); list-style: none; border-radius: 4px;
      }
      .ig-settings summary:hover { color: var(--ig-ink); }
      .ig-settings summary::-webkit-details-marker { display: none; }
      .ig-settings details[open] .ig-arrow { transform: rotate(90deg); }
      .ig-settings .ig-sizes { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: 6px; }
      .ig-settings .ig-sizes button { padding: 6px 4px; gap: 8px; min-height: 34px; font-variant-numeric: tabular-nums; }
      .ig-settings .ig-aspect { display: block; flex: none; border: 1.5px solid currentColor; border-radius: 2.5px; opacity: .75; }
      .ig-settings .ig-range { display: flex; align-items: center; gap: 10px; min-height: 36px; font-size: 12px; font-variant-numeric: tabular-nums; }
      .ig-settings .ig-range input { flex: 1; accent-color: var(--ig-brand); }
      .ig-settings .ig-patterns { display: grid; gap: 8px; grid-template-columns: minmax(0,1fr); }
      .ig-settings .ig-patterns .ig-chips { margin-bottom: 6px; }
      .ig-settings .ig-example { display: flex; gap: 10px; padding: 12px; align-items: center; background: var(--ig-tint); border-radius: 10px; }
      .ig-settings .ig-example .ig-icon { color: var(--ig-accent); }
      .ig-settings code { font: 12px/1.6 ui-monospace, monospace; color: var(--ig-ink); white-space: pre-wrap; }
      .ig-settings .ig-switches { border: 1px solid var(--ig-border); border-radius: 12px; padding: 0 12px; }
      .ig-settings .ig-switch { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 0; cursor: pointer; }
      .ig-settings .ig-switch + .ig-switch { border-top: 1px solid var(--ig-border); }
      .ig-settings .ig-switch input {
        appearance: none; flex: none; position: relative; width: 34px; height: 20px; padding: 0; cursor: pointer;
        background: color-mix(in srgb, var(--ig-ink) 28%, transparent); border-radius: 12px; corner-shape: round; border: 0;
      }
      .ig-settings .ig-switch input::after {
        content: ''; position: absolute; inset: 3px auto auto 3px; height: 14px; width: 14px; background: var(--ig-bg); border-radius: 50%; corner-shape: round;
      }
      .ig-settings .ig-switch input:checked { background: var(--ig-brand); }
      .ig-settings .ig-switch input:checked::after { transform: translateX(14px); }
      .ig-settings .ig-footer {
        position: sticky; bottom: 0; z-index: 1; margin-top: 20px; padding: 12px 0; border-top: 1px solid var(--ig-border);
        background: var(--ig-footer-bg); display: grid; gap: 10px; grid-template-columns: minmax(0, 1fr);
      }
      /* The host's scrollport has a 24px bottom inset below sticky content. */
      .ig-settings .ig-footer::after { content: ''; position: absolute; inset: 100% 0 auto; height: 24px; background: inherit; pointer-events: none; }
      .ig-settings :is(.ig-footer-row, .ig-actions, .ig-issue, .ig-saved, .ig-confirm) { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
      .ig-settings .ig-confirm { padding: 10px; border-radius: 10px; background: var(--ig-wash); }
      .ig-settings .ig-confirm span { flex: 1 1 150px; }
      .ig-settings .ig-confirm .ig-discard { color: var(--ig-danger-ink); }
      .ig-settings .ig-setup { color: var(--ig-accent); font-size: 12px; text-align: start; }
      .ig-settings .ig-setup:hover { text-decoration: underline; text-underline-offset: 3px; }
      .ig-settings .ig-actions { margin-inline-start: auto; justify-content: end; }
      .ig-settings .ig-saved { color: color-mix(in srgb, var(--ig-success) 65%, var(--ig-ink)); gap: 4px; }
      .ig-settings .ig-issue, .ig-settings .ig-empty [role=alert] { color: var(--ig-danger-ink); font-size: 12px; max-height: 9em; overflow: auto; }
      .ig-settings .ig-issue span { flex: 1 1 160px; }
      .ig-settings .ig-issue button { font-size: 12px; text-decoration: underline; text-underline-offset: 3px; }
      .ig-settings .ig-btn { min-height: 34px; padding: 6px 13px; border: 1px solid var(--ig-border); font-weight: 500; }
      .ig-settings .ig-btn:hover:enabled { background-color: var(--ig-wash); }
      .ig-settings .ig-save { min-width: 84px; border-color: transparent; background-color: var(--ig-brand); color: var(--ig-bg); }
      .ig-settings .ig-save:hover:enabled { background-color: var(--dsw-alias-button-primary-hover, var(--ig-brand)); }
      .ig-settings .ig-empty { padding: 28px 0; color: var(--ig-muted); }
      .ig-settings .ig-empty > * + * { margin-top: 14px; }
      @container ig-settings (max-width: 535px) {
        .ig-settings [role=tab] .ig-icon { display: none; }
      }
      @container ig-settings (max-width: 450px) {
        .ig-settings .ig-pair { grid-template-columns: minmax(0,1fr); gap: 14px; }
        .ig-settings .ig-tabs { grid-template-columns: repeat(3,minmax(0,1fr)); }
        .ig-settings .ig-track { display: none; }
        .ig-settings [role=tab] { font-size: 12px; gap: 3px; }
        .ig-settings [role=tab][aria-selected=true] { background: var(--ig-layer); box-shadow: inset 0 0 0 1px var(--ig-border); }
        .ig-settings .ig-prints { width: 94px; }
        .ig-settings .ig-spark { right: 0; }
        .ig-settings .ig-sizes button { flex-direction: column; gap: 5px; }
      }
      @container ig-settings (max-width: 330px) {
        .ig-settings .ig-prints { display: none; }
        .ig-settings .ig-sizes { grid-template-columns: repeat(2,minmax(0,1fr)); }
      }
      @media (forced-colors: active) {
        .ig-settings .ig-switch input { appearance: auto; }
        .ig-settings .ig-switch input::after { display: none; }
      }
      @keyframes dsh-ig-print { from { transform: scale(.85) rotate(-8deg); opacity: 0; } }
      @media (prefers-reduced-motion: no-preference) {
        .ig-settings .ig-track, .ig-settings .ig-switch input::after { transition: transform .26s var(--ig-ease); }
        .ig-settings .ig-print { animation: dsh-ig-print .48s var(--ig-ease); transition: width .32s var(--ig-ease), height .32s var(--ig-ease); }
        .ig-settings .ig-spark { animation: dsh-ig-print .38s .16s var(--ig-ease) backwards; }
        .ig-settings :is(.ig-panel:not([hidden]), details[open] .ig-chips, .ig-saved, .ig-issue, .ig-confirm) { animation: dsh-ig-enter .23s var(--ig-ease); }
      }
    `;

    function progress(label) {
      return h('div', { className: 'ig-progress', role: 'progressbar', 'aria-label': label });
    }

    const TABS = [
      ['theme', 'sectionTheme'],
      ['connection', 'sectionConnection'], ['defaults', 'sectionDefaults'],
      ['files', 'sectionFiles'], ['advanced', 'sectionAdvanced'],
    ];

    function SettingsTabs({ id, current, change, errorTab, t }) {
      const index = TABS.findIndex(([key]) => key === current);
      const onKeyDown = (event) => {
        const next = { Home: 0, End: TABS.length - 1, ArrowLeft: index - 1, ArrowRight: index + 1 }[event.key];
        if (typeof next !== 'number') return;
        event.preventDefault();
        const target = (next + TABS.length) % TABS.length;
        change(TABS[target][0]);
        event.currentTarget.querySelectorAll('[role=tab]')[target].focus();
      };
      return h('div', { className: 'ig-tabs', role: 'tablist', 'aria-label': t('title'), onKeyDown,
        style: { '--ig-tab-count': TABS.length } },
        h('span', { 'aria-hidden': true, className: 'ig-track', style: { transform: `translateX(${100 * index}%)` } }),
        TABS.map(([key, label]) => h('button', {
          key, id: `${id}-tab-${key}`, role: 'tab', type: 'button', tabIndex: current === key ? 0 : -1,
          'aria-selected': current === key, 'aria-controls': `${id}-panel-${key}`, onClick: () => change(key),
        }, icon(key), t(label), errorTab === key ? h('span', { className: 'ig-dot', 'aria-hidden': true }) : null)),
      );
    }

    function Row({ id, label, hint, children }) {
      return h('div', { className: 'ig-row' },
        h('label', { className: 'ig-label', htmlFor: id }, label),
        children,
        hint ? h('div', { className: 'ig-note', id: `${id}-hint` }, hint) : null,
      );
    }

    function TextField({ type = 'text', value, onChange, symbol, children, ...input }) {
      return h('div', { className: 'ig-control' },
        symbol ? icon(symbol) : null,
        h('input', {
          ...input, type, className: 'ig-input', spellCheck: false, autoComplete: 'off', value: value ?? '',
          onChange: (event) => onChange(event.target.value),
        }),
        children,
      );
    }

    function SelectField({ options, value, format = String, onChange, ...input }) {
      const invalid = !options.includes(value);
      return h('select', {
        ...input, value, className: 'ig-input', 'aria-invalid': invalid || input['aria-invalid'],
        onChange: (event) => onChange(event.target.value),
      }, invalid ? h('option', { value: String(value), disabled: true }, String(value)) : null,
      ...options.map((option) => h('option', { key: String(option), value: String(option) }, format(option))));
    }

    function Chip({ active, children, ...props }) {
      return h('button', { type: 'button', className: 'ig-chip', 'aria-pressed': active, ...props }, children);
    }

    function CheckField({ label, value, onChange }) {
      return h('label', { className: 'ig-switch' }, label,
        h('input', { type: 'checkbox', role: 'switch', 'aria-checked': value, checked: value,
          onChange: (event) => onChange(event.target.checked) }),
      );
    }

    const asNumber = (value, fallback) => {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : fallback;
    };

    const SIZE_STEP = 16;
    const MIN_PIXELS = 655360;
    const MAX_PIXELS = 8294400;

    function checkSize(value, maxEdge, format) {
      if (!value || value === 'auto') return { ok: true, auto: true };
      const match = /^(\d{2,5})x(\d{2,5})$/.exec(value);
      if (!match) return { ok: false, reason: 'format' };
      const width = Number(match[1]);
      const height = Number(match[2]);
      if (!width || !height) return { ok: false, reason: 'format' };
      if (width % SIZE_STEP !== 0 || height % SIZE_STEP !== 0) return { ok: false, reason: 'step' };
      if (Math.max(width, height) / Math.min(width, height) > 3) return { ok: false, reason: 'ratio' };
      if (Math.max(width, height) > maxEdge) return { ok: false, reason: 'cap', maxEdge };
      const pixels = width * height;
      if (format !== 'gif' && pixels < MIN_PIXELS) return { ok: false, reason: 'floor', minPixels: MIN_PIXELS };
      if (pixels > MAX_PIXELS) return { ok: false, reason: 'ceiling', maxPixels: MAX_PIXELS };
      return { ok: true, value: `${width}x${height}` };
    }

    function resolutionError(verdict, t) {
      if (verdict.ok) return null;
      const text =
        verdict.reason === 'step'
          ? t('sizeStepError')
          : verdict.reason === 'cap'
            ? t('sizeCapError').replace('{cap}', String(verdict.maxEdge))
            : verdict.reason === 'ratio'
              ? t('sizeRatioError')
              : verdict.reason === 'floor'
                ? t('sizeFloorError').replace('{min}', String(verdict.minPixels))
                : verdict.reason === 'ceiling'
                  ? t('sizeCeilingError').replace('{max}', String(verdict.maxPixels))
                  : t('sizeFormatError');
      return { name: 'defaultResolution', text, reason: verdict.reason };
    }

    function defaultError(form, t) {
      const size = checkSize(form.defaultResolution, form.maxEdge, form.outputFormat);
      if (!size.ok) return resolutionError(size, t);
      for (const [name, options, label] of [
        ['outputFormat', FORMATS, 'labelFormat'], ['background', BACKGROUNDS, 'labelBackground'],
        ['complexity', COMPLEXITIES, 'labelComplexity'], ['moderation', MODERATIONS, 'labelModeration'],
      ]) {
        if (!options.includes(form[name])) return { name, text: t('optionError').replace('{field}', t(label)) };
      }
      if (!COUNTS.includes(form.count)) return { name: 'count', text: t('countError') };
      if (form.outputFormat === 'svg' && form.count !== 1) return { name: 'count', text: t('svgCountError') };
      if (form.background === 'transparent' && !['png', 'webp'].includes(form.outputFormat)) {
        return { name: 'background', text: t('backgroundError') };
      }
      if ([...form.safetyIdentifier.trim()].length > 128) return { name: 'safetyIdentifier', text: t('identifierError') };
      if (!Number.isInteger(form.maxEdge) || form.maxEdge < SIZE_STEP) return { name: 'maxEdge', text: t('edgeError') };
      if (form.requestTimeoutSec < 30 || form.requestTimeoutSec > 2147483) {
        return { name: 'requestTimeoutSec', text: t('timeoutError') };
      }
      return null;
    }

    function normalize(raw) {
      const option = (value, fallback) => typeof value === 'string' ? value.trim().toLowerCase() || fallback : fallback;
      return {
        apiUrl: typeof raw?.apiUrl === 'string' ? raw.apiUrl : '',
        secret: typeof raw?.secret === 'string' ? raw.secret : '',
        model: typeof raw?.model === 'string' ? raw.model : BUILTIN_MODELS[0],
        count: asNumber(raw?.count, 1),
        outputFormat: option(raw?.outputFormat, 'png'),
        outputCompression: asNumber(raw?.outputCompression, 100),
        background: option(raw?.background, 'auto'),
        moderation: option(raw?.moderation, 'auto'),
        complexity: option(raw?.complexity, 'auto'),
        safetyIdentifier: typeof raw?.safetyIdentifier === 'string' ? raw.safetyIdentifier : '',
        user: typeof raw?.user === 'string' ? raw.user : '',
        outputDir: typeof raw?.outputDir === 'string' ? raw.outputDir : '',
        fileNameFormat: typeof raw?.fileNameFormat === 'string' ? raw.fileNameFormat : '{time}-{prompt}',
        defaultResolution: option(raw?.defaultResolution, 'auto'),
        requestTimeoutSec: asNumber(raw?.requestTimeoutSec, 600),
        maxEdge: asNumber(raw?.maxEdge, 3840),
        sendsModeration: raw?.sendsModeration !== false,
        sendsOutputCompression: raw?.sendsOutputCompression !== false,
        sendsComplexity: raw?.sendsComplexity !== false,
      };
    }

    const unwrap = (response) => {
      if (response && typeof response === 'object' && 'ok' in response) {
        if (response.ok) return { ok: true, value: response.value };
        const message = response.error?.message ?? response.error?.code ?? 'the settings call was refused';
        return { ok: false, code: response.error?.code, message: String(message) };
      }
      return { ok: true, value: response };
    };

    function countLabel(count, t) {
      return count === 1 ? t('singleImage') : t('countSummary').replace('{n}', String(count));
    }

    // The small print in the header changes shape with the user's chosen canvas.
    function dimensions(resolution, edge) {
      const [width, height] = resolution.split('x').map(Number);
      const ratio = width / height;
      if (!Number.isFinite(ratio) || ratio > 3 || ratio < 1 / 3) return { width: edge, height: edge * .72 };
      return { width: Math.round(edge * Math.min(1, ratio)), height: Math.round(edge * Math.min(1, 1 / ratio)) };
    }

    function SettingsHeader({ form, t }) {
      const resolution = form.defaultResolution;
      return h('header', { className: 'ig-header' },
        h('div', null,
          h('h2', null, t('title')),
          h('div', { className: 'ig-summary' },
            h('span', null, t('summary')),
            h('strong', null, resolution === 'auto' ? t('resolutionAuto') : resolution.replace('x', '×')),
            h('strong', null, form.outputFormat.toUpperCase()),
            h('strong', null, countLabel(form.count, t)),
          ),
        ),
        h('div', { className: 'ig-prints', 'aria-hidden': true },
          h('div', { className: 'ig-back-print' }),
          h('div', { className: 'ig-print', style: dimensions(resolution, 66) },
            h('svg', { viewBox: '0 0 72 56', preserveAspectRatio: 'xMidYMid slice', width: '100%', height: '100%', fill: 'currentColor' },
              h('circle', { cx: 42, cy: 20, r: 7, fill: 'var(--dsw-alias-state-warn-primary, currentColor)' }),
              h('path', { d: 'M0 38 18 16Q20 14 22 16L55 52H0Z', opacity: .38 }),
              h('path', { d: 'M0 42Q14 32 27 37T72 22V56H0Z', opacity: .62 }),
              h('path', { d: 'M0 31Q24 32 37 44T72 40V56H0Z' }),
            ),
          ),
          h('svg', { className: 'ig-spark', viewBox: '0 0 24 24', width: 22, height: 22, fill: 'currentColor' },
            h('path', { d: 'M11 1Q12 11 21 12Q12 13 11 23Q10 13 1 12Q10 11 11 1M20 0Q20 4 24 4Q20 4 20 8Q20 4 16 4Q20 4 20 0' })),
        ),
      );
    }

    function ModelPresets({ form, patch, t }) {
      const dated = (model) => /-\d{4}-\d{2}-\d{2}$/.test(model);
      const choice = (model) => h(Chip, {
        key: model, title: model, 'aria-label': model, active: form.model === model, onClick: () => patch('model')(model),
      }, dated(model) ? model : model.replace('gpt-image-', '').replace('-flare', ' Flare').replace('-sunburst', ' Sunburst').replace(/^2$/, 'GPT Image 2'));
      return h('div', { className: 'ig-models' },
        h('div', { className: 'ig-chips' }, BUILTIN_MODELS.filter((model) => !dated(model)).map(choice)),
        h('details', null,
          h('summary', null, icon('arrow', 13), t('versions')),
          h('div', { className: 'ig-chips' }, BUILTIN_MODELS.filter(dated).map(choice)),
        ),
      );
    }

    function SizePresets({ form, patch, t }) {
      return h('div', { className: 'ig-sizes', role: 'group', 'aria-label': t('labelResolution') },
        RESOLUTION_PRESETS.map((preset) => h(Chip, {
          key: preset, active: form.defaultResolution === preset, onClick: () => patch('defaultResolution')(preset),
        }, preset === 'auto' ? icon('image') : h('span', { className: 'ig-aspect', 'aria-hidden': true, style: dimensions(preset, 16) }),
        preset === 'auto' ? t('resolutionAuto') : preset.replace('x', '×'))),
      );
    }

    function FilePresets({ form, patch, t }) {
      const pattern = form.fileNameFormat;
      const setPattern = patch('fileNameFormat');
      // Illustrative only: the Host still owns sanitising names and detecting the actual format.
      const example = (pattern.trim() || NAME_PRESETS[0]).replaceAll('{time}', '2026-09-08T17-30-00-000')
        .replaceAll('{prompt}', t('samplePrompt')).replaceAll('{index}', '1').replaceAll('{uniq}', 'e2b43a71');
      const ext = form.outputFormat === 'jpeg' ? 'jpg' : form.outputFormat;
      return h('div', { className: 'ig-patterns' },
        h('div', { className: 'ig-note' }, t('templates')),
        h('div', { className: 'ig-chips' }, NAME_PRESETS.map((preset) => h(Chip, {
          key: preset, active: pattern === preset, onClick: () => setPattern(preset),
        }, preset))),
        h('div', { className: 'ig-note' }, t('appendToken')),
        h('div', { className: 'ig-chips' }, NAME_TOKENS.map((token) => h(Chip, {
          key: token, title: token, onClick: () => setPattern(pattern + token),
        }, icon('plus', 13), t(token.slice(1, -1))))),
        h('div', { className: 'ig-example' }, icon('file', 18), h('div', null,
          h('div', { className: 'ig-note' }, t('nameExample')), h('code', null, `${example}.${ext}`))),
      );
    }

    function PalettePicker({ id, t }) {
      const flowPalette = useFlowPalette();
      return h('div', { className: 'ig-row ig-palette', role: 'group', 'aria-labelledby': `${id}-palette` },
        h('div', { className: 'ig-label', id: `${id}-palette` }, t('labelFlowPalette')),
        h('div', { className: 'ig-chips' }, FLOW_PALETTES.map((item) => h('button', {
          key: item.id, type: 'button', className: 'ig-swatch', 'aria-pressed': flowPalette === item.id,
          'aria-label': t(`palette_${item.id}`), onClick: () => flowPaletteStore.set(item.id),
        }, h('span', {
          className: 'ig-swatch-color', 'aria-hidden': true,
          style: { background: `linear-gradient(125deg, ${item.colors.join(', ')})` },
        }), t(`palette_${item.id}`)))),
        h('div', { className: 'ig-note' }, t('hintFlowPalette')),
      );
    }

    function ThemeSettings({ id, theme, t }) {
      return h('div', { className: 'ig-appearance' },
        h('fieldset', { className: 'ig-theme-options', 'aria-describedby': `${id}-theme-hint` },
          h('legend', { className: 'ig-label' }, t('labelTheme')),
          h('div', { className: 'ig-note', id: `${id}-theme-hint` }, t('hintTheme')),
          h('div', { className: 'ig-theme-list' }, THEMES.map((value) => {
            const label = `${id}-theme-${value}`;
            return h('label', { key: value, className: 'ig-theme-option' },
              h('input', { type: 'radio', name: `${id}-theme`, value, checked: theme === value,
                'aria-labelledby': label, 'aria-describedby': `${label}-info`, onChange: () => themeStore.set(value) }),
              h('span', null,
                h('span', { className: 'ig-label', id: label }, t(`theme_${value}`)),
                h('span', { className: 'ig-note', id: `${label}-info` }, t(`themeInfo_${value}`))),
            );
          })),
        ),
        theme === 'minimal' ? null : h(PalettePicker, { id, t }),
      );
    }

    function makeSettingsSection(resolveApi) {
      return function SettingsSection() {
        const t = useLanguage();
        const theme = usePluginTheme();
        const id = React.useId();
        const root = React.useRef(null);
        const focusTarget = React.useRef(null);
        const lastConfigTab = React.useRef('connection');
        const [tab, setTab] = useState('theme');
        const [state, setState] = useState({ status: 'loading' });
        const [form, setForm] = useState(null);
        const [keyVisible, setKeyVisible] = useState(false);
        const [busy, setBusy] = useState(false);
        const [message, setMessage] = useState(null);
        const [confirmReload, setConfirmReload] = useState(false);
        const [refreshing, setRefreshing] = useState(false);

        const load = useCallback(async (keepDraft = false) => {
          const fail = (message) => {
            if (keepDraft) setMessage({ kind: 'error', text: message });
            else setState({ status: 'error', message });
          };
          const api = resolveApi();
          if (!api || typeof api.describe !== 'function') {
            return fail(`${t('noSettingsApi')} (resolveApi returned ${api === undefined ? 'undefined' : typeof api})`);
          }
          try {
            const described = unwrap(await api.describe());
            if (!described.ok) return fail(described.message);
            const payload = described.value;
            const views = Array.isArray(payload?.namespaces) ? payload.namespaces : [];
            // Another image provider can expose the same fields. Never read or mutate its form.
            const view = views.find((row) => row?.ns === NS);
            if (!view) {
              if (keepDraft) return fail(t('missing'));
              setState({ status: 'missing' });
              return;
            }
            const original = normalize(view.value);
            setForm(original);
            setState({
              status: 'ready',
              original,
              ns: view.ns,
              revision: view.revision,
              writable: payload?.writable !== false,
              secrets: Array.isArray(view.secrets) ? view.secrets : [],
            });
            return true;
          } catch (error) {
            fail(String(error?.message ?? error));
          }
        }, []);

        useEffect(() => {
          load();
        }, [load]);

        useLayoutEffect(() => {
          if (focusTarget.current) {
            root.current?.querySelector(`[name="${focusTarget.current}"]`)?.focus();
            focusTarget.current = null;
          }
        }, [tab]);

        const changeTab = (next) => {
          if (next !== tab) setKeyVisible(false);
          if (next === 'theme' && tab !== 'theme') lastConfigTab.current = tab;
          setConfirmReload(false);
          setTab(next);
        };
        const patch = (key) => (value) => {
          setConfirmReload(false);
          setMessage(null);
          setForm((current) => ({ ...current, [key]: value }));
        };
        const problem = form && defaultError(form, t);
        const pending = busy || refreshing;
        const canSave = state.status === 'ready' && state.writable && !pending && !problem;

        const save = async () => {
          if (!canSave) return;
          const api = resolveApi();
          if (typeof api?.mutate !== 'function') {
            setMessage({ kind: 'error', text: t('noSettingsApi') });
            return;
          }
          setBusy(true);
          setKeyVisible(false);
          setConfirmReload(false);
          setMessage(null);
          try {
            const ops = FIELDS.map((field) => ({
              op: 'set',
              path: [field],
              value: form[field],
            }));
            const written = unwrap(await api.mutate(state.ns, ops, state.revision));
            if (!written.ok) throw Object.assign(new Error(written.message), { code: written.code });
            const view = written.value;
            const original = normalize(view?.value ?? form);
            setForm(original);
            setState((current) => ({
              ...current,
              original,
              revision: view?.revision ?? current.revision,
              secrets: Array.isArray(view?.secrets) ? view.secrets : current.secrets,
            }));
            setMessage({ kind: 'ok', text: t('saved') });
          } catch (error) {
            const text = String(error?.message ?? error);
            const conflict = /settings[_/]conflict|changed since it was read/i.test(`${error?.code ?? ''} ${text}`);
            if (conflict && !await load(true)) return;
            setMessage({ kind: 'error', text: conflict ? t('conflict') : text });
          } finally {
            setBusy(false);
          }
        };

        const dirty = form && FIELDS.some((name) => form[name] !== state.original?.[name]);
        const reload = async () => {
          setConfirmReload(false);
          setMessage(null);
          setKeyVisible(false);
          if (state.status !== 'ready') {
            setState({ status: 'loading' });
            return load();
          }
          setRefreshing(true);
          try { await load(true); } finally { setRefreshing(false); }
        };
        const shell = (...children) => h('div', { className: 'dsh-ig ig-settings', 'data-ig-theme': theme, ref: root },
          h('style', null, SHARED_CSS + SETTINGS_CSS), ...children);
        const appearance = () => h(ThemeSettings, { id, theme, t });
        if (state.status !== 'ready') {
          const loading = state.status === 'loading';
          return shell(
            h('div', { className: 'ig-empty' },
              h('div', { role: state.status === 'error' ? 'alert' : 'status' },
                state.message ?? t(loading ? 'loading' : 'missing')),
              loading ? progress(t('loading')) : h('button', { type: 'button', className: 'ig-btn', onClick: reload },
                icon('reload'), t('reload')),
            ),
            loading ? null : h('h2', null, t('sectionTheme')),
            loading ? null : appearance(),
          );
        }

        const errorTab = problem && (['safetyIdentifier', 'requestTimeoutSec', 'moderation'].includes(problem.name)
          ? 'advanced' : 'defaults');
        const missing = Object.keys(CONNECTION_LABELS).find(name => !form[name].trim());
        const focusField = (target, name) => {
          if (tab === target) root.current?.querySelector(`[name="${name}"]`)?.focus();
          else {
            focusTarget.current = name;
            changeTab(target);
          }
        };
        const row = (name, label, hint, render) => {
          const inputId = `${id}-${name}`;
          const invalid = problem?.name === name;
          const descriptions = [hint && `${inputId}-hint`, invalid && `${id}-issue`].filter(Boolean);
          return h(Row, { id: inputId, label: t(label), hint: hint && t(hint) }, render({
            name, id: inputId, value: form[name], onChange: patch(name), 'aria-invalid': invalid,
            'aria-describedby': descriptions.join(' ') || undefined,
          }));
        };
        const text = (name, label, hint, props, suffix) => row(name, label, hint, (input) =>
          h(TextField, { ...input, ...props }, suffix));
        const select = (name, label, hint, options, format = t) => row(name, label, hint, (input) => h(SelectField, {
          ...input, options, format,
          onChange: name === 'count' ? (value) => input.onChange(asNumber(value, 1)) : input.onChange,
        }));
        const panel = (key, ...children) => h('div', {
          id: `${id}-panel-${key}`, role: 'tabpanel', 'aria-labelledby': `${id}-tab-${key}`,
          hidden: tab !== key, className: 'ig-panel',
        }, ...children);
        const pair = (...children) => h('div', { className: 'ig-pair' }, ...children);
        const presets = { form, patch, t };
        const compressionHint = !form.sendsOutputCompression ? 'notSent'
          : ['jpeg', 'webp'].includes(form.outputFormat) ? null : 'compressionFormats';
        const onThemeTab = tab === 'theme';
        const needsSetup = missing && state.writable && !problem && !pending && !confirmReload;
        const returnToConfig = () => {
          const previous = lastConfigTab.current;
          changeTab(previous);
          root.current?.querySelector(`[aria-controls="${id}-panel-${previous}"]`)?.focus();
        };

        return shell(
          h(SettingsHeader, { form, t }),
          h(SettingsTabs, { id, current: tab, change: changeTab, errorTab, t }),
          panel('theme', appearance()),
          h('fieldset', { className: 'ig-form', hidden: onThemeTab, disabled: pending || !state.writable, 'aria-busy': pending },
            panel('connection',
              row('model', 'labelModel', 'hintModel', (input) => [
                h(TextField, { ...input, key: 'model', symbol: 'model', placeholder: BUILTIN_MODELS[0] }),
                h(ModelPresets, { ...presets, key: 'choices' }),
              ]),
              text('apiUrl', 'labelApiUrl', 'hintApiUrl', { symbol: 'link', placeholder: 'https://api.openai.com/v1' }),
              text('secret', 'labelApiKey', 'hintApiKey', {
                type: keyVisible ? 'text' : 'password', symbol: 'key', placeholder: 'sk-...',
              }, h('button', { type: 'button', className: 'ig-reveal', 'aria-controls': `${id}-secret`,
                onClick: () => setKeyVisible((current) => !current) }, keyVisible ? t('hideKey') : t('showKey'))),
            ),
            panel('defaults',
              h('div', { className: 'ig-note' }, t('hintDefaults')),
              row('defaultResolution', 'labelResolution', 'hintResolution', (input) => [
                h(TextField, { ...input, key: 'size', value: form.defaultResolution === 'auto' ? '' : form.defaultResolution,
                  placeholder: t('resolutionPlaceholder'), onChange: (value) => input.onChange(value.trim().toLowerCase() || 'auto') }),
                h(SizePresets, { ...presets, key: 'choices' }),
              ]),
              pair(
                text('maxEdge', 'labelMaxEdge', 'hintMaxEdge', {
                  type: 'number', min: SIZE_STEP, onChange: (value) => patch('maxEdge')(asNumber(value, 3840)),
                }, h('span', { className: 'ig-unit' }, 'px')),
                select('count', 'labelCount', null, COUNTS, (count) => countLabel(count, t)),
              ),
              pair(
                select('outputFormat', 'labelFormat', 'hintFormat', FORMATS, (format) => format.toUpperCase()),
                select('background', 'labelBackground', 'hintBackground', BACKGROUNDS),
              ),
              pair(
                row('outputCompression', 'labelCompression', compressionHint, (input) => h('div', { className: 'ig-range' },
                  h('input', { ...input, type: 'range', min: 0, max: 100, disabled: Boolean(compressionHint),
                    onChange: (event) => input.onChange(asNumber(event.target.value, 100)) }),
                  h('span', null, `${form.outputCompression}%`))),
                select('complexity', 'labelComplexity', form.sendsComplexity ? 'hintComplexity' : 'notSent', COMPLEXITIES),
              ),
            ),
            panel('files',
              text('outputDir', 'labelOutputDir', 'hintOutputDir', { symbol: 'files', placeholder: t('outputDirPlaceholder') }),
              text('fileNameFormat', 'labelFileName', 'hintFileName', { symbol: 'file', placeholder: t('fileNamePlaceholder') }),
              h(FilePresets, presets),
            ),
            panel('advanced',
              pair(
                text('requestTimeoutSec', 'labelTimeout', 'hintTimeout', {
                  type: 'number', min: 30, max: 2147483, onChange: (value) => patch('requestTimeoutSec')(asNumber(value, 600)),
                }, h('span', { className: 'ig-unit' }, t('seconds'))),
                select('moderation', 'labelModeration', form.sendsModeration ? 'hintModeration' : 'notSent', MODERATIONS),
              ),
              pair(
                text('safetyIdentifier', 'labelSafetyIdentifier', 'hintSafetyIdentifier', { placeholder: 'user-1234' }),
                text('user', 'labelUser', 'hintUser'),
              ),
              h('div', { className: 'ig-row', role: 'group', 'aria-label': t('labelCompatibility') },
                h('div', { className: 'ig-label' }, t('labelCompatibility')),
                h('div', { className: 'ig-note' }, t('hintCompatibility')),
                h('div', { className: 'ig-switches' }, [
                  ['sendsModeration', 'toggleModeration'], ['sendsOutputCompression', 'toggleCompression'],
                  ['sendsComplexity', 'toggleComplexity'],
                ].map(([name, label]) => h(CheckField, { key: name, label: t(label), value: form[name], onChange: patch(name) }))),
              ),
            ),
          ),
          onThemeTab && !dirty && !pending && !message && !problem && !needsSetup ? null : h('footer', { className: 'ig-footer' },
            problem ? h('div', { className: 'ig-issue', role: 'alert', 'data-size-error': problem.reason },
              icon('error'), h('span', { id: `${id}-issue` }, problem.text),
              h('button', { type: 'button', onClick: () => focusField(errorTab, problem.name) },
                t('fix').replace('{section}', t(TABS.find(([key]) => key === errorTab)[1]))),
            ) : null,
            message?.kind === 'error' ? h('div', { className: 'ig-issue', role: 'alert' }, icon('error'), message.text) : null,
            pending ? progress(t(busy ? 'saving' : 'loading')) : null,
            confirmReload ? h('div', { className: 'ig-confirm', role: 'group', 'aria-label': t('discard'),
              onKeyDown: (event) => {
                if (event.key === 'Escape') {
                  event.stopPropagation();
                  setConfirmReload(false);
                }
              } },
              h('span', null, t('discard')),
              h('button', { className: 'ig-btn', type: 'button', autoFocus: true, onClick: () => setConfirmReload(false) }, t('cancel')),
              h('button', { className: 'ig-btn ig-discard', type: 'button', onClick: reload }, t('confirmReload')),
            ) : null,
            h('div', { className: 'ig-footer-row' },
              h('div', { role: 'status', className: 'ig-note' },
                !state.writable && !onThemeTab ? t('readOnly') : message?.kind === 'ok'
                  ? h('span', { className: 'ig-saved' }, icon('check'), message.text)
                  : pending ? t(busy ? 'saving' : 'loading') : dirty ? t('unsaved') : null),
              needsSetup ? h('button', {
                type: 'button', className: 'ig-setup', onClick: () => focusField('connection', missing),
              }, t('connectionNeeded').replace('{field}', t(CONNECTION_LABELS[missing])), icon('arrow', 13)) : null,
              onThemeTab ? (dirty || message?.kind === 'error') && !problem ? h('button', {
                type: 'button', className: 'ig-setup', onClick: returnToConfig,
              }, t('backToConfig'), icon('arrow', 13)) : null : h('div', { className: 'ig-actions' },
                h('button', { className: 'ig-btn', type: 'button', disabled: pending,
                  onClick: () => dirty ? setConfirmReload(true) : reload() }, icon('reload', 15), t('reload')),
                h('button', { className: 'ig-btn ig-save', type: 'button', disabled: !canSave, onClick: save },
                  busy ? t('saving') : t('save')),
              ),
            ),
          ),
        );
      };
    }

    function readResult(block) {
      try {
        const raw = block.meta;
        const meta = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (meta && typeof meta === 'object' && !Array.isArray(meta)) return meta;
      } catch { /* Older or incomplete result. */ }
      return {};
    }

    function readImages(meta) {
      try {
        const images = meta.images;
        if (!Array.isArray(images)) return [];
        // Keep the original positions, including missing entries. Never consult a legacy URL.
        return Array.from({ length: images.length }, (_, index) => {
          try {
            const image = images[index];
            const path = image?.path;
            if (typeof path === 'string' && !/[\u0000-\u001f\u007f]/u.test(path)) {
              if (/^(?:\/|[a-zA-Z]:[/\\]|\\\\)/u.test(path)) return { path };
              return { name: path };
            }
            if (typeof image?.name === 'string') return { name: image.name };
          } catch { /* A malformed entry must not hide its siblings. */ }
          return {};
        });
      } catch {
        return [];
      }
    }

    // Legacy records and live argument readers can be partial. Read one field at a time so
    // an unreadable diagnostic or argument never replaces the whole result with the boundary.
    function field(obj, key) {
      try { return obj?.[key]; } catch { return undefined; }
    }

    function textOf(value) {
      return typeof value === 'string' ? value.trim() : '';
    }

    function failureInfo(block, meta, t) {
      const error = field(block, 'error');
      const code = textOf(field(error, 'code'));
      const name = textOf(field(error, 'name'));
      const content = field(block, 'content');
      const parts = new Set();
      const add = (value) => {
        const text = textOf(value).replace(/^Error:\s*/i, '')
          .replace(/(^|[\s:"'])Bearer[ \t]+[a-z0-9._~+\/-]+=*/gim, '$1Bearer [redacted]');
        if (text) parts.add(text);
      };
      add(field(error, 'reason'));
      add(field(error, 'message'));
      add(error);
      if (Array.isArray(content)) {
        for (const item of content) {
          if (field(item, 'type') === 'text') add(field(item, 'text'));
        }
      } else add(content);
      if (!parts.size) {
        const metaError = field(meta, 'error');
        add(field(metaError, 'message'));
        add(metaError);
        if (!parts.size) add(field(meta, 'summary'));
      }
      const messages = [...parts];
      const details = messages.join('\n');
      // DSH persists cancellation codes and synthesizes 'interrupted' when a turn closes.
      // Ordinary Error objects only contribute text, including failures from older versions.
      let label = 'generationFailed';
      if (code === 'interrupted' || name === 'Interrupted') label = 'interrupted';
      else if (['ABORTED', 'ABORTED_BEFORE_DISPATCH', 'APPROVAL_CANCELLED'].includes(code) || name === 'AbortError'
        || messages.some((text) => /^(?:tool call aborted|(?:Image generation|This call) was cancell?ed)\b/i.test(text))) label = 'cancelled';
      else if (name === 'TimeoutError' || code === 'ETIMEDOUT'
        || messages.some((text) => /^(?:Image generation timed out|The operation was aborted due to timeout|Image API answered HTTP (?:408|504|524))\b/i.test(text))) label = 'timedOut';
      else if (messages.some((text) => text.startsWith('Image save failed.'))) label = 'saveFailed';
      const stopped = label === 'interrupted' || label === 'cancelled';
      const fallback = stopped ? '' : code || name || t('noErrorDetails');
      return { label, stopped, details: details || fallback };
    }

    // Same native-path contract as DSH fileMediaUrl. Only the host knows the file version (v).
    let nextLoad = 0;
    function previewSource(path) {
      const base = globalThis.document?.baseURI;
      if (typeof base !== 'string' || !/^(?:https?:|dsh-app:\/\/app\/)/u.test(base)) return null;
      if (!/^(?:\/|[a-zA-Z]:[/\\])/u.test(path) || /^[/\\]{2}|[\u0000-\u001f\u007f]/u.test(path)) return null;
      try {
        return new URL(`api/file?path=${encodeURIComponent(path)}&load=image-gen-${++nextLoad}`, base).href;
      } catch {
        return null;
      }
    }

    const SLOW_LOAD_MS = 15000;
    const itemStyle = { width: 260, maxWidth: '100%', minWidth: 0 };
    function frameStyle(ratio) {
      return { width: '100%', aspectRatio: String(ratio || 1), overflow: 'hidden',
        ...(ratio && ratio < 1 ? { maxWidth: Math.round(312 * ratio) } : {}) };
    }

    function frameRatio(width, height) {
      const ratio = width / height;
      return width > 0 && height > 0 && ratio >= 1 / 3 && ratio <= 3 ? ratio : null;
    }

    // The endpoint returns no intermediate frames. This is an honest waiting
    // illustration: only the active generation stage animates, while preview
    // cards receive a quiet paper field until the saved image is decoded.
    function LightField({ active = false }) {
      const rawId = typeof useId === 'function' ? useId() : 'ig-paint';
      const id = String(rawId).replace(/[^a-zA-Z0-9_-]/gu, '') || 'ig-paint';
      const washBlur = `${id}-wash-blur`;
      if (!active) return h('div', { className: 'ig-art', 'aria-hidden': true });

      return h('div', { className: 'ig-art ig-flow', 'aria-hidden': true },
        h('svg', { className: 'ig-abstract', viewBox: '0 0 360 200', preserveAspectRatio: 'xMidYMid slice',
          focusable: false },
          h('defs', null,
            h('filter', { id: washBlur, x: '-30%', y: '-40%', width: '160%', height: '180%' },
              h('feGaussianBlur', { stdDeviation: 12 })),
          ),
          h('g', { className: 'ig-abstract-washes', filter: `url(#${washBlur})` },
            h('path', { className: 'ig-wash ig-wash-a', d: 'M-52 158 C31 28 96 39 151 107 S278 180 414 54', fill: 'none' }),
            h('path', { className: 'ig-wash ig-wash-b', d: 'M-66 47 C44 126 83 -8 183 84 S310 187 426 58', fill: 'none' }),
            h('path', { className: 'ig-wash ig-wash-c', d: 'M-42 202 C67 149 113 37 226 108 S329 183 407 103', fill: 'none' }),
            h('path', { className: 'ig-wash ig-wash-d', d: 'M-35 105 C50 177 132 168 182 54 S302 21 405 123', fill: 'none' }),
          ),
        ),
        h('div', { className: 'ig-glass', 'aria-hidden': true }),
        h('div', { className: 'ig-grain', 'aria-hidden': true }),
        h('svg', { viewBox: '0 0 240 240', className: 'ig-stars', fill: 'currentColor', 'aria-hidden': true },
          [[119, 120, 1], [139, 99, .46], [100, 137, .31], [52, 78, .2], [183, 155, .28], [72, 178, .18], [164, 46, .17]].map(
            ([x, y, scale], index) => h('g', { key: index, transform: `translate(${x} ${y}) scale(${scale})` },
              h('path', { d: 'M0 -19C2 -5 5 -2 17 0C5 2 2 5 0 19C-2 5 -5 2 -17 0C-5 -2 -2 -5 0 -19Z',
                style: { animationDelay: `${-index * .84}s` } }),
            ),
          ),
        ),
      );
    }

    const CARD_MOTION = '.ig-card:not(:where([data-ig-theme=minimal]))';
    const CARD_CSS = `
      .dsh-ig.ig-card {
        /* The waiting illustration uses a fixed palette, separate from UI colors. */
        --ig-art-paper: #fff;
        --ig-art-track: #51457538;
        --ig-art-track-edge: #ffffff40;
        --ig-art-beam: #ffffffb3;
        --ig-art-grain-warm: #ffe375;
        --ig-art-grain-cool: #007958;
        --ig-art-glint-shadow: #97460970;
        container: ig-card / inline-size; width: 100%; background: var(--ig-layer); border: 1px solid var(--ig-border);
        border-radius: 16px; padding: 14px; margin: 8px 0; min-width: 0;
      }
      .dsh-ig.ig-card[data-ig-theme=classic] { border-radius: 8px; corner-shape: round; padding: 12px; margin: 6px 0; }
      .ig-card[data-ig-theme=classic] :is(.ig-frame, .ig-pane, .ig-action) { border-radius: 6px; corner-shape: round; }
      .ig-card[data-ig-theme=classic] .ig-pane { background: var(--ig-bg); border: 1px solid var(--ig-border); }
      .ig-card[data-ig-theme=minimal] > .ig-progress { margin-top: 10px; }
      .ig-card .ig-heading, .ig-card .ig-state, .ig-card .ig-heading strong, .ig-card .ig-meta,
      .ig-card .ig-caption-title, .ig-card .ig-tools, .ig-card .ig-live-label { display: flex; align-items: center; gap: 7px; }
      .ig-card .ig-heading { flex-wrap: wrap; gap: 6px 10px; }
      .ig-card .ig-heading strong { font-size: 13px; font-weight: 600; }
      .ig-card .ig-heading strong .ig-icon { color: var(--ig-accent); }
      .ig-card .ig-state { font-size: 12px; color: var(--ig-muted); gap: 4px; }
      .ig-card [data-tone=working] { color: var(--ig-accent); }
      .ig-card [data-tone=done], .ig-card .ig-copied { color: color-mix(in srgb, var(--ig-success) 65%, var(--ig-ink)); }
      .ig-card [data-tone=error] { color: var(--ig-danger-ink); }
      .ig-card .ig-meta { margin-inline-start: auto; font-size: 12px; color: var(--ig-muted); font-variant-numeric: tabular-nums; flex-wrap: wrap; }
      .ig-card .ig-meta > span + span::before { content: '·'; margin-inline-end: 7px; }
      .ig-card .ig-body { display: grid; grid-template-columns: minmax(0,1fr); align-items: start; gap: 12px 16px; margin-top: 12px; }
      .ig-card .ig-body:empty, .ig-card .ig-info:empty { display: none; }
      .ig-card .ig-frame {
        isolation: isolate; display: grid; place-items: center; position: relative; border-radius: 12px; max-width: 260px;
        justify-self: center; background: var(--ig-wash); text-align: center; font-size: 12px; color: var(--ig-muted);
      }
      .ig-card .ig-frame::after {
        content: ''; position: absolute; inset: 0; border-radius: inherit; box-shadow: inset 0 0 0 1px var(--ig-border); pointer-events: none;
      }
      .ig-card .ig-stage > .ig-progress {
        position: absolute; inset: auto 7% 7%; width: 86%; height: 3px; z-index: 5;
        background: var(--ig-art-track); box-shadow: 0 0 0 1px var(--ig-art-track-edge);
      }
      .ig-card .ig-stage > .ig-progress::before {
        background: linear-gradient(90deg, transparent, var(--ig-art-paper) 36% 84%, var(--ig-art-beam));
        animation-duration: 2s;
      }
      .ig-card .ig-art, .ig-card .ig-abstract,
      .ig-card .ig-glass, .ig-card .ig-grain {
        position: absolute; inset: 0; pointer-events: none;
      }
      .ig-card .ig-art {
        overflow: hidden; contain: strict; isolation: isolate;
        background: var(--ig-wash);
      }
      /* A white glass base keeps the color washes independent of the host theme. */
      .ig-card .ig-flow {
        background: var(--ig-art-paper);
      }
      .ig-card .ig-abstract { width: 100%; height: 100%; overflow: visible; z-index: 1; }
      .ig-card .ig-wash { stroke-linecap: round; stroke-width: 82; opacity: .42; transform-origin: center; }
      .ig-card .ig-wash-a { stroke: var(--ig-flow-a); }
      .ig-card .ig-wash-b { stroke: var(--ig-flow-b); }
      .ig-card .ig-wash-c { stroke: var(--ig-flow-c); }
      .ig-card .ig-wash-d { stroke: var(--ig-flow-d); }
      .ig-card .ig-glass {
        z-index: 2;
        backdrop-filter: blur(13px) saturate(1.25); -webkit-backdrop-filter: blur(13px) saturate(1.25);
      }
      .ig-card .ig-grain {
        z-index: 3; opacity: .08;
        background-image: radial-gradient(var(--ig-art-grain-warm) .65px, transparent .8px), radial-gradient(var(--ig-art-grain-cool) .55px, transparent .8px);
        background-position: 0 0, 1.5px 1.5px; background-size: 4px 4px, 5px 5px;
      }
      .ig-card .ig-stars {
        position: absolute; inset: 0; z-index: 5; width: 100%; height: 100%; color: var(--ig-art-paper);
        filter: drop-shadow(0 1px 5px var(--ig-art-glint-shadow));
      }
      .ig-card .ig-solo .ig-item { display: contents; }
      .ig-card .ig-gallery { display: grid; gap: 16px; grid-template-columns: repeat(auto-fit,minmax(min(100%,180px),1fr)); }
      .ig-card .ig-gallery .ig-item { min-width: 0; }
      .ig-card .ig-gallery .ig-frame { max-width: 100%; margin-inline: auto; }
      .ig-card .ig-batch .ig-caption { margin-top: 8px; }
      .ig-card .ig-batch .ig-missing { align-self: center; }
      .ig-card .ig-missing { border: 1px dashed var(--ig-border); border-radius: 10px; padding: 12px; }
      .ig-card .ig-thumb, .ig-card .ig-thumb img { position: absolute; inset: 0; width: 100%; height: 100%; border-radius: inherit; }
      .ig-card .ig-thumb:focus-visible { outline-offset: -3px; }
      .ig-card .ig-frame[data-preview=ready] {
        background-color: var(--ig-bg); background-image: conic-gradient(var(--ig-wash) 25%, transparent 0 50%, var(--ig-wash) 0 75%, transparent 0);
        background-size: 16px 16px;
      }
      .ig-card .ig-frame .ig-open {
        position: absolute; inset: 9px 9px auto auto; border-radius: 50%; corner-shape: round; padding: 5px; width: 25px; height: 25px;
        color: var(--ig-ink); background: var(--ig-layer); opacity: 0;
      }
      .ig-card .ig-thumb:is(:hover,:focus-visible) .ig-open { opacity: 1; }
      @media (hover: none), (pointer: coarse) { .ig-card .ig-frame .ig-open { opacity: 1; } }
      .ig-card .ig-preview-msg { display: grid; position: relative; gap: 8px; justify-items: center; max-width: 90%; }
      .ig-card .ig-preview-msg > .ig-progress { width: 100%; justify-self: stretch; }
      .ig-card .ig-preview-msg [role=status] { color: var(--ig-ink); border-radius: 8px; padding: 4px 8px; background: var(--ig-layer); }
      .ig-card .ig-batch .ig-art, .ig-card [data-preview=slow] .ig-art { opacity: .34; }
      .ig-card [data-preview=ready] .ig-art { opacity: 0; visibility: hidden; }
      .ig-card .ig-caption { min-width: 0; display: grid; grid-template-columns: minmax(0,1fr); gap: 7px; }
      .ig-card .ig-caption-title { min-width: 0; }
      .ig-card .ig-caption-title .ig-icon { color: var(--ig-muted); }
      .ig-card .ig-name { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; text-align: start; font-weight: 550; border-radius: 4px; }
      .ig-card button.ig-name:hover { color: var(--ig-accent); text-decoration: underline; text-underline-offset: 3px; }
      .ig-card .ig-tools { flex-wrap: wrap; }
      .ig-card .ig-action { border: 1px solid var(--ig-border); padding: 4px 10px; min-height: 28px; font-size: 12px; }
      .ig-card .ig-action:hover:not([aria-disabled=true]) { color: var(--ig-accent); background: var(--ig-tint); }
      .ig-card .ig-path { user-select: text; }
      .ig-card .ig-info { min-width: 0; }
      .ig-card .ig-disclosure { border-top: 1px solid var(--ig-border); }
      .ig-card .ig-disclosure > button { width: 100%; justify-content: flex-start; gap: 8px; font-size: 12px; padding: 9px 2px; color: var(--ig-muted); }
      .ig-card .ig-disclosure > button:is(:hover,[aria-expanded=true]) { color: var(--ig-ink); }
      .ig-card .ig-disclosure .ig-arrow { margin-inline-start: auto; }
      .ig-card .ig-pane { border-radius: 10px; padding: 8px 10px; font-size: 12px; line-height: 1.6; background: var(--ig-wash); min-width: 0; }
      .ig-card .ig-live { margin-bottom: 12px; }
      .ig-card .ig-lines { display: -webkit-box; -webkit-box-orient: vertical; overflow: hidden; }
      .ig-card .ig-live-label { font-size: 12px; margin-bottom: 6px; color: var(--ig-muted); }
      .ig-card .ig-params { display: grid; gap: 6px; grid-template-columns: repeat(auto-fit,minmax(min(100%,145px),1fr)); }
      .ig-card .ig-expanded { margin-bottom: 10px; }
      .ig-card .ig-diagnostic { margin-top: 10px; }
      .ig-card .ig-diagnostic[role=alert] { background: color-mix(in srgb, var(--ig-danger) 7%, transparent); }
      @container ig-card (min-width: 435px) {
        .ig-card .ig-solo { grid-template-columns: minmax(0, min(44%,var(--ig-column,260px))) minmax(0,1fr); grid-template-rows: auto 1fr; }
        .ig-card .ig-solo .ig-frame { grid-column: 1; grid-row: 1 / 3; }
        .ig-card .ig-solo .ig-caption { grid-column: 2; grid-row: 1; padding-top: 3px; }
        .ig-card .ig-solo .ig-info { grid-column: 2; grid-row: 2; }
        .ig-card .ig-solo .ig-info:first-of-type, .ig-card .ig-solo .ig-stage + .ig-info { grid-row: 1 / 3; }
      }
      @container ig-card (max-width: 434px) {
        .ig-card .ig-frame[data-wide=true] { max-width: 100%; }
        .ig-card .ig-gallery { gap: 12px; grid-template-columns: repeat(auto-fit,minmax(min(100%,140px),1fr)); }
      }
      @keyframes dsh-ig-glass-wash-a {
        0%,100% { transform: translate(-13%,12%) rotate(-12deg) scale(.94); opacity: .4; }
        50% { transform: translate(14%,-16%) rotate(17deg) scale(1.16); opacity: .76; }
      }
      @keyframes dsh-ig-glass-wash-b {
        0%,100% { transform: translate(16%,-11%) rotate(12deg) scale(1.12); opacity: .48; }
        50% { transform: translate(-13%,15%) rotate(-17deg) scale(.9); opacity: .72; }
      }
      @keyframes dsh-ig-glass-wash-c {
        0%,100% { transform: translate(-10%,16%) rotate(6deg) scale(.9); opacity: .4; }
        50% { transform: translate(12%,-13%) rotate(-15deg) scale(1.12); opacity: .68; }
      }
      @keyframes dsh-ig-glass-wash-d {
        0%,100% { transform: translate(13%,10%) rotate(-15deg) scale(.96); opacity: .34; }
        50% { transform: translate(-14%,-11%) rotate(13deg) scale(1.14); opacity: .61; }
      }
      @keyframes dsh-ig-glint {
        0%, 100% { opacity: .5; transform: scale(.76) rotate(-6deg); }
        48% { opacity: 1; transform: scale(1.12) rotate(8deg); }
      }
      @keyframes dsh-ig-focus {
        from { opacity: .2; filter: blur(14px); transform: scale(1.06); }
        55% { opacity: 1; }
        to { filter: blur(0); transform: scale(1); }
      }
      @media (prefers-reduced-motion: no-preference) {
        ${CARD_MOTION} .ig-frame { transition: aspect-ratio .32s var(--ig-ease); }
        .ig-card .ig-flow .ig-wash-a { animation: dsh-ig-glass-wash-a 8s ease-in-out infinite; }
        .ig-card .ig-flow .ig-wash-b { animation: dsh-ig-glass-wash-b 8s ease-in-out infinite -1.6s; }
        .ig-card .ig-flow .ig-wash-c { animation: dsh-ig-glass-wash-c 8s ease-in-out infinite -3.2s; }
        .ig-card .ig-flow .ig-wash-d { animation: dsh-ig-glass-wash-d 8s ease-in-out infinite -4.8s; }
        .ig-card .ig-stars path { transform-box: fill-box; transform-origin: center; animation: dsh-ig-glint 4s ease-in-out infinite; }
        ${CARD_MOTION} [data-preview=ready] .ig-art { transition: opacity .48s, visibility 0s .48s; }
        ${CARD_MOTION} [data-preview=ready] img { animation: dsh-ig-focus .58s var(--ig-ease); }
        ${CARD_MOTION} .ig-open { transition: opacity .18s; }
        ${CARD_MOTION} :is(.ig-expanded, .ig-diagnostic, .ig-copied, .ig-state, .ig-stage) { animation: dsh-ig-enter .28s var(--ig-ease); }
      }
      @media (prefers-reduced-motion: reduce) {
        .ig-card .ig-wash { animation: none; opacity: .5; }
        .ig-card .ig-stars path { animation: none; opacity: .6; }
      }
    `;

    // Clipboard actions compete across previews. Folder and copy notices compete within one preview.
    let latestCopy = 0;
    let copiedPreview = null;
    // One instance per session/call/position/path. A retry also replaces the native img node,
    // so late events from the previous request can never settle a different load.
    class ImagePreview extends React.Component {
      state = { src: previewSource(this.props.path), status: 'loading', notice: null };
      latestAction = 0;
      visible = false;
      autoRetried = false;
      remaining = SLOW_LOAD_MS;
      setFrame = (node) => { this.frame = node; };
      setImage = (node) => {
        // React can detach refs while hiding a tree. Keep decoded images, cancel pending loads.
        if (!node) {
          if (this.image && !this.image.complete) this.image.removeAttribute('src');
        }
        else if (!node.hasAttribute('src')) node.src = this.state.src;
        this.image = node;
      };

      componentDidMount() {
        this.active = true;
        // React can reattach an instance after its request and success timer were disposed.
        if (this.state.openingFolder || this.state.notice === 'copied') {
          this.setState({ openingFolder: false, ...(this.state.notice === 'copied' ? { notice: null } : {}) });
        }
        if (!this.state.src || !this.frame) return;
        const doc = this.frame.ownerDocument;
        const win = doc.defaultView;
        this.doc = doc;
        this.inView = !win.IntersectionObserver;
        if (win.IntersectionObserver) {
          this.observer = new win.IntersectionObserver((entries) => {
            for (const entry of entries) {
              const returning = this.observed && !this.inView;
              this.inView = entry.isIntersecting && entry.intersectionRatio > 0;
              this.syncVisibility(returning);
              this.observed = true;
            }
          }, { threshold: 0.001 });
          this.observer.observe(this.frame);
        } else {
          win.addEventListener('scroll', this.resume, true);
          win.addEventListener('resize', this.resume);
        }
        doc.addEventListener('visibilitychange', this.resume);
        win.addEventListener('pageshow', this.resume);
        win.addEventListener('online', this.resume);
        this.syncVisibility(false);
      }

      componentWillUnmount() {
        this.active = false;
        this.latestAction++;
        this.clearCopied();
        this.folderRequest?.abort();
        this.folderRequest = null;
        this.pauseTimer();
        this.observer?.disconnect();
        if (!this.doc) return;
        const win = this.doc.defaultView;
        this.doc.removeEventListener('visibilitychange', this.resume);
        win.removeEventListener('pageshow', this.resume);
        win.removeEventListener('online', this.resume);
        win.removeEventListener('scroll', this.resume, true);
        win.removeEventListener('resize', this.resume);
      }

      pauseTimer() {
        if (this.timer == null) return;
        clearTimeout(this.timer);
        this.timer = null;
        this.remaining = Math.max(0, this.remaining - (performance.now() - this.started));
      }

      resume = (event) => {
        const moved = event.type === 'scroll' || event.type === 'resize';
        this.syncVisibility(!moved || !this.visible);
      };

      syncVisibility(recover) {
        if (!this.active || !this.doc || !this.frame) return;
        const { status, src } = this.state;
        if (!src) return;
        this.visible = this.inView && !this.doc.hidden;
        if (this.visible && !this.observer) {
          const win = this.doc.defaultView;
          const rect = this.frame.getBoundingClientRect();
          this.visible = rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.right > 0 &&
            rect.top < win.innerHeight && rect.left < win.innerWidth;
        }
        if (!this.visible) {
          this.pauseTimer();
          return;
        }
        if (status === 'ready') return;
        // A suspended tab can miss the load/error event. Only recover a completed, broken
        // request, never a still-pending lazy load or a previously displayed image.
        const complete = this.image?.complete && this.image.getAttribute('src') === src;
        if (complete && this.image.naturalWidth > 0) return this.settle(src, 'ready');
        if (status === 'failed' || (recover && complete)) {
          if (recover && !this.autoRetried) this.reload(true);
          else if (status !== 'failed') this.settle(src, 'failed');
          return;
        }
        if (status === 'loading' && this.timer == null) {
          this.started = performance.now();
          this.timer = setTimeout(() => this.settle(src, 'slow'), this.remaining);
        }
      }

      settle(src, status) {
        if (!this.active || this.state.src !== src) return;
        this.pauseTimer();
        const intrinsic = status === 'ready' && frameRatio(this.image?.naturalWidth, this.image?.naturalHeight);
        this.setState((current) => {
          if (current.src !== src || !['loading', 'slow'].includes(current.status)) return null;
          return intrinsic ? { status, intrinsic } : { status };
        });
      }

      reload(automatic = false) {
        this.pauseTimer();
        this.autoRetried = automatic;
        this.remaining = SLOW_LOAD_MS;
        this.setState({ src: previewSource(this.props.path), status: 'loading' }, () => this.syncVisibility(false));
      }

      openFolder = async () => {
        if (!this.active || this.folderRequest) return;
        const action = ++this.latestAction;
        this.clearCopied();
        const request = new AbortController();
        this.folderRequest = request;
        this.setState({ openingFolder: true, notice: null });
        let notice;
        try {
          notice = typeof this.props.revealImage === 'function'
            ? await this.props.revealImage(this.props.path, request.signal)
            : 'folderUnavailable';
        } catch {
          notice = 'folderFailed';
        }
        if (this.folderRequest !== request) return;
        this.folderRequest = null;
        if (this.active) this.setState({ openingFolder: false, ...(action === this.latestAction ? { notice } : {}) });
      };

      clearCopied = () => {
        if (copiedPreview !== this) return;
        copiedPreview = null;
        clearTimeout(this.copyTimer);
        if (this.active) this.setState(current => current.notice === 'copied' ? { notice: null } : null);
      };

      copy = async () => {
        if (!this.active) return;
        const copy = ++latestCopy;
        const action = ++this.latestAction;
        copiedPreview?.clearCopied();
        let notice = 'copied';
        try {
          await navigator.clipboard.writeText(this.props.path);
        } catch {
          notice = 'copyManually';
        }
        if (!this.active || copy !== latestCopy || action !== this.latestAction) return;
        this.setState({ notice });
        if (notice === 'copied') {
          copiedPreview = this;
          this.copyTimer = setTimeout(this.clearCopied, 2000);
        }
      };

      render() {
        const { path, position, openFile, t } = this.props;
        const { src, status, notice, openingFolder } = this.state;
        const failed = !src || status === 'failed';
        const ready = status === 'ready';
        const name = path.split(/[/\\]/).pop() || path;
        const canOpen = typeof openFile === 'function';
        const open = () => openFile(path);
        const labelFor = (label) => `${t(label)}: ${position}. ${name}`;
        const openProps = canOpen ? { type: 'button', onClick: open, 'aria-label': labelFor('openFile') } : {};
        const action = (label, onClick, busy = false) => h('button', {
          type: 'button', 'aria-label': labelFor(label), 'aria-disabled': busy, onClick: busy ? undefined : onClick,
          className: 'ig-action',
        }, t(label));
        const message = failed ? 'previewFailed' : status === 'slow' ? 'previewSlow' : 'previewLoading';
        const thumbnail = failed ? null : h(canOpen ? 'button' : 'span', {
          ...openProps, title: path, className: 'ig-thumb',
        }, h('img', {
          key: src, src, ref: this.setImage, alt: `${t('imageAlt')}: ${name}`,
          loading: 'lazy', decoding: 'async',
          onLoad: () => this.settle(src, 'ready'),
          onError: () => this.settle(src, 'failed'),
          style: { objectFit: 'contain', opacity: ready ? 1 : 0 },
        }), ready && canOpen ? icon('open') : null);

        const ratio = this.state.intrinsic || this.props.ratio;
        return h('div', { className: 'ig-item', style: this.props.solo ? itemStyle : undefined },
          h('div', { ref: this.setFrame, style: frameStyle(ratio), className: 'ig-frame', 'data-wide': ratio > 1,
            'data-preview': failed ? 'failed' : status },
            !failed && (!ready || this.props.solo) ? h(LightField) : null,
            !ready ? h('div', { className: 'ig-preview-msg' },
              failed ? icon('error', 23) : null,
              h('span', { role: 'status' }, t(message)),
              failed ? null : progress(t(message)),
            ) : null,
            thumbnail,
          ),
          h('div', { className: 'ig-caption' },
            h('div', { className: 'ig-caption-title' }, icon('file', 15),
              h(canOpen ? 'button' : 'span', { ...openProps, className: 'ig-name', title: path }, name)),
            h('div', { className: 'ig-tools' },
              action(openingFolder ? 'openingFolder' : 'openFolder', this.openFolder, !!openingFolder),
              action('copyPath', this.copy),
              src && (failed || status === 'slow') ? action('retry', () => this.reload()) : null,
            ),
            !canOpen ? h('div', { className: 'ig-note' }, t('noSidebar')) : null,
            notice ? h('div', { role: 'status', className: `ig-note ig-${notice}` }, t(notice)) : null,
            notice === 'copyManually' ? h('input', { value: path, readOnly: true, 'aria-label': t('copyPath'),
              onFocus: (event) => event.target.select(), className: 'ig-input' })
              : failed || !canOpen || notice === 'folderFailed' || notice === 'folderUnavailable'
                ? h('div', { className: 'ig-path ig-note' }, path) : null,
          ),
        );
      }
    }

    function parseArgs(raw) {
      if (typeof raw !== 'string') return null;
      try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
      } catch {
        return null;
      }
    }

    function parsePartialArgs(raw) {
      if (typeof raw !== 'string' || raw.length === 0) return null;
      // Bound only the incomplete-JSON fallback. A 32k prompt can use six bytes per escape.
      raw = raw.slice(0, 256 * 1024);
      const salvaged = {};
      for (const field of ['prompt', 'resolution', 'quality', 'format', 'complexity', 'background', 'location']) {
        const pattern = new RegExp(`"${field}"\\s*:\\s*"`);
        const match = pattern.exec(raw);
        if (!match) continue;
        const start = match.index + match[0].length;
        let end = start;
        while (end < raw.length && raw[end] !== '"') {
          if (raw[end] === '\\') {
            if (end + 1 === raw.length) break;
            end++;
          }
          end++;
        }
        const fragment = raw.slice(start, end);
        try {
          salvaged[field] = JSON.parse(`"${fragment}"`);
        } catch {
          salvaged[field] = fragment;
        }
      }
      const number = /"count"\s*:\s*(\d+)/.exec(raw);
      if (number) salvaged.count = Number(number[1]);
      return Object.keys(salvaged).length > 0 ? salvaged : null;
    }

    function readCallArgs(block, settled, partial) {
      const raw = field(block, 'argsRaw');
      const preferred = settled ? field(field(block, 'call'), 'argsRaw') : partial;
      const parsed = parseArgs(preferred) ?? parseArgs(raw) ?? parsePartialArgs(preferred) ?? parsePartialArgs(raw);
      if (parsed) return parsed;
      // Current DSH may expose only PartialArguments in the preparing phase.
      const view = field(block, 'args');
      if (!view) return null;
      const args = {};
      for (const key of ['prompt', 'quality', 'resolution', 'format', 'background', 'complexity', 'location', 'mask', 'markup',
        'count', 'frames', 'frameDurationMs', 'images']) {
        try {
          const value = view.text?.(key) ?? view.value?.(key);
          if (value !== undefined) args[key] = value;
        } catch { /* A single invalid argument must not hide the failure. */ }
      }
      return Object.keys(args).length ? args : null;
    }

    function renderDisclosure(label, expanded, onToggle, body, symbol = 'prompt') {
      return h('div', { className: 'ig-disclosure' },
        h('button', { type: 'button', 'aria-expanded': String(expanded), onClick: onToggle },
          icon(symbol, 14), label, icon('arrow', 14)),
        expanded ? h('div', { className: 'ig-expanded' }, body) : null,
      );
    }

    const LIVE_PROMPT_LINES = 5;
    const LIVE_PROMPT_LINE_HEIGHT = 20;

    const LIVE_PROMPT_MAX_HEIGHT = LIVE_PROMPT_LINES * LIVE_PROMPT_LINE_HEIGHT + 16;
    const LIVE_PROMPT_STYLE = {
      fontSize: 12,
      lineHeight: `${LIVE_PROMPT_LINE_HEIGHT}px`,
      maxHeight: `${LIVE_PROMPT_MAX_HEIGHT}px`,
      overflow: 'hidden',
      whiteSpace: 'pre-wrap',
      overflowWrap: 'anywhere',
    };

    function promptPane(prompt, prefix) {
      return h(
        'div',
        {
          key: `${prefix}-prompt`,
          className: 'ig-pane', tabIndex: 0,
          style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 260, overflowY: 'auto' },
        },
        prompt,
      );
    }

    function measureLineCut(element, maxHeight) {
      const doc = element?.ownerDocument;
      if (!doc?.createRange || typeof doc.createTreeWalker !== 'function' || !element.firstChild) return null;
      // Read once: inside the loop this forced a layout per character.
      const paneTop = element.getBoundingClientRect().top;
      const walker = doc.createTreeWalker(element, 4);
      const range = doc.createRange();
      let consumed = 0;
      let whole = '';
      let node = walker.nextNode();
      while (node) {
        const value = typeof node.nodeValue === 'string' ? node.nodeValue : '';
        whole += value;
        for (let index = 0; index < value.length; index += 1) {
          range.setStart(node, index);
          range.setEnd(node, index + 1);
          const box = range.getBoundingClientRect();

          if (box.height === 0 && box.width === 0) {
            consumed += 1;
            continue;
          }

          if (box.bottom - paneTop >= maxHeight) {
            return { text: whole.slice(0, consumed), truncated: true };
          }
          consumed += 1;
        }
        node = walker.nextNode();
      }
      return { text: whole, truncated: false };
    }

    function LivePrompt({ prompt, label, lines, lineHeight }) {
      const [measured, setMeasured] = useState(null);
      const ref = React.useRef(null);
      const cut = measured?.prompt === prompt ? measured.text : null;

      // Native clamping reflows the complete text on every pane resize, without reading
      // layout for each streaming update. Only older engines need a measured fallback.
      useLayoutEffect(() => {
        const node = ref.current;
        const win = node?.ownerDocument?.defaultView;
        if (!win || win.CSS?.supports?.('-webkit-line-clamp', '5')) return;
        let width = node.clientWidth;
        if (cut === null && width > 0) {
          const result = measureLineCut(node, lines * lineHeight);
          if (result?.truncated) setMeasured({ prompt, text: Array.from(result.text).slice(0, -2).join('').trimEnd() });
        }
        const reset = () => {
          if (node.clientWidth === width) return;
          width = node.clientWidth;
          // Render the original text before measuring again, never the previous cut.
          setMeasured({ prompt: null, width });
        };
        if (win.ResizeObserver) {
          const observer = new win.ResizeObserver(reset);
          observer.observe(node);
          return () => observer.disconnect();
        }
        win.addEventListener('resize', reset);
        return () => win.removeEventListener('resize', reset);
      }, [prompt, lines, lineHeight, measured]);

      return h(
        'div',
        { key: 'live-prompt', className: 'ig-live' },
        h('div', { className: 'ig-live-label' }, icon('prompt', 14), label),
        h('div', { className: 'ig-pane', style: LIVE_PROMPT_STYLE },
          h('div', { ref, className: 'ig-lines', style: { whiteSpace: 'pre-wrap', WebkitLineClamp: lines } },
            cut ?? prompt, cut !== null ? h('span', { 'data-live-prompt-cut': 'true' }, '…') : null)),
      );
    }

    function renderPromptDisclosure(prompt, expanded, onToggle, label) {
      if (typeof prompt !== 'string' || prompt.length === 0) return null;
      return renderDisclosure(`${label} (${prompt.length})`, expanded, onToggle, promptPane(prompt, 'collapsed'));
    }

    function renderLivePrompt(prompt, t) {
      if (typeof prompt !== 'string' || prompt.length === 0) return null;
      return h(LivePrompt, {
        key: 'live-prompt',
        prompt,

        label: `${t('livePrompt')} (${t('receivedChars').replace('{n}', String(prompt.length))})`,
        lines: LIVE_PROMPT_LINES,
        lineHeight: LIVE_PROMPT_LINE_HEIGHT,
      });
    }

    function renderParamsDisclosure(args, images, expanded, onToggle, t, size) {
      const hasArgs = args && typeof args === 'object';
      const rows = [];
      const add = (key, value) => {
        if (textOf(value) || Number.isFinite(value)) rows.push(h('div', { key }, `${t(key)}: ${value}`));
      };
      if (hasArgs || textOf(size)) add('paramResolution', textOf(size) || textOf(args?.resolution) || t('defaultSize'));
      if (hasArgs) {
        add('paramQuality', args.quality);
        add('paramFormat', args.format);
        add('paramComplexity', args.complexity);
        add('paramCount', args.count);
        add('paramBackground', args.background);
        add('paramFrames', args.frames);
        if (Number.isFinite(args.frameDurationMs)) add('paramFrameDuration', `${args.frameDurationMs} ms`);
        add('paramLocation', args.location);
        if (Array.isArray(args.images)) add('paramImages', args.images.length);
        add('paramMask', args.mask);
        add('paramMarkup', args.markup);
      }

      if (images && images.length > 0) add('paramFiles', images.length);
      if (rows.length === 0) return null;
      return renderDisclosure(
        `${t('expandParams')} (${rows.length})`,
        expanded,
        onToggle,
        h('div', { className: 'ig-pane ig-params' }, rows),
        'defaults',
      );
    }

    const usableDisclosure = (candidate) =>
      candidate && typeof candidate.expanded === 'boolean' && typeof candidate.toggle === 'function' ? candidate : null;

    function makeToolCardFace() {
      return { hooks: { toolCallArgumentsPartial: bindToolCallArgumentsPartial } };
    }

    function bindToolCallArgumentsPartial(_standard, context) {
      const assistant = context?.assistant;
      const callId = context?.callId;
      const subscribe = (listener) => {
        try {
          const dispose = assistant?.subscribe?.(listener);
          if (typeof dispose === 'function') return dispose;
        } catch { /* Old streaming sources may have been disposed. */ }
        return () => {};
      };
      const getSnapshot = () => {

        try {
          if (assistant === undefined) return '';
          const blocks = assistant.getSnapshot()?.blocks;
          if (!Array.isArray(blocks)) return '';
          const found = blocks.find((candidate) => candidate.kind === 'tool-call' && candidate.callId === callId);
          return found && typeof found.argsRaw === 'string' ? found.argsRaw : '';
        } catch {
          return '';
        }
      };
      return function useToolCallArgumentsPartial() {
        return useSyncExternalStore(subscribe, getSnapshot);
      };
    }

    function ToolCallView(props) {
      const t = useLanguage();
      const theme = usePluginTheme();
      const animated = theme !== 'minimal';
      const selectedPalette = useFlowPalette();
      const flowColors = animated ? (FLOW_PALETTES.find((palette) => palette.id === selectedPalette) ?? FLOW_PALETTES[0]).colors : null;

      const safeProps = props && typeof props === 'object' ? props : {};
      const block = safeProps.block && typeof safeProps.block === 'object' ? safeProps.block : {};
      const [fallbackPromptOpen, setFallbackPromptOpen] = useState(false);
      const [fallbackParamsOpen, setFallbackParamsOpen] = useState(false);

      let promptHarness = null;
      let paramsHarness = null;
      try {
        promptHarness = usableDisclosure(typeof safeProps.useDisclosure === 'function' ? safeProps.useDisclosure() : null);
      } catch {
        promptHarness = null;
      }
      try {
        paramsHarness = usableDisclosure(typeof safeProps.useDisclosure === 'function' ? safeProps.useDisclosure() : null);
      } catch {
        paramsHarness = null;
      }

      let livePartial = null;
      try {
        livePartial = typeof safeProps.useToolCallArgumentsPartial === 'function' ? safeProps.useToolCallArgumentsPartial() : null;
      } catch {
        livePartial = null;
      }

      const settled = safeProps.phase === 'result' || field(block, 'kind') === 'tool-result';
      const running = !settled;
      const args = readCallArgs(block, settled, livePartial);
      const meta = settled ? readResult(block) : {};
      const errorFlag = field(block, 'isError');
      const failed = settled && (errorFlag === true || (errorFlag == null && Boolean(field(block, 'error'))));
      const failure = failed ? failureInfo(block, meta, t) : null;
      const images = settled && !failure ? readImages(meta) : [];
      const resultLabel = failure ? t(failure.label) : images.length ? countLabel(images.length, t) : t('emptyResult');
      const prompt = typeof args?.prompt === 'string' ? args.prompt : '';

      const promptOpen = promptHarness ? promptHarness.expanded : fallbackPromptOpen;
      const paramsOpen = paramsHarness ? paramsHarness.expanded : fallbackParamsOpen;
      const togglePrompt = () => {
        if (promptHarness) promptHarness.toggle();
        else setFallbackPromptOpen((value) => !value);
      };
      const toggleParams = () => {
        if (paramsHarness) paramsHarness.toggle();
        else setFallbackParamsOpen((value) => !value);
      };

      const tone = running ? 'working' : failure ? (failure.stopped ? 'stopped' : 'error') : images.length ? 'done' : 'empty';
      const badge = { done: 'check', error: 'error', stopped: 'stop', empty: 'image' }[tone];
      const size = failed ? '' : textOf(field(meta, 'size')) || textOf(args?.resolution);
      const dimensions = /^(\d{2,5})x(\d{2,5})$/i.exec(size);
      const ratio = dimensions && frameRatio(Number(dimensions[1]), Number(dimensions[2]));
      const format = textOf(field(meta, 'format')) || textOf(args?.format);
      const summary = [
        dimensions && size.replace(/x/i, '×'),
        FORMATS.includes(format) && format.toUpperCase(),
        running && COUNTS.includes(args?.count) && countLabel(args.count, t),
      ].filter(Boolean);
      const promptView = running && prompt
        ? renderLivePrompt(prompt, t)
        : renderPromptDisclosure(prompt, promptOpen, togglePrompt, t(promptOpen ? 'collapsePrompt' : 'expandPrompt'));
      const paramsView = renderParamsDisclosure(args, images, paramsOpen, toggleParams, t, failed ? undefined : field(meta, 'size'));
      const solo = images.length === 1 && Boolean(images[0].path);
      const showStage = running && animated;
      const layout = solo || (showStage && (promptView || paramsView)) ? 'ig-solo' : images.length ? 'ig-batch' : '';
      const previews = images.map(({ path, name }, index) => {
        const key = JSON.stringify([safeProps.sessionId, safeProps.callId ?? block.callId, index, path]);
        return path
          ? h(ImagePreview, { key, path, solo, ratio, position: index + 1, openFile: safeProps.openFile,
            revealImage: safeProps.revealImage, t })
          : h('div', { key, className: 'ig-missing ig-note' }, `${index + 1}. ${name ? `${name} · ` : ''}${t('missingPath')}`);
      });

      return h('div', {
        className: 'dsh-ig ig-card', 'data-ig-theme': theme, 'data-flow-palette': flowColors ? selectedPalette : undefined,
        style: flowColors ? { '--ig-flow-a': flowColors[0], '--ig-flow-b': flowColors[1], '--ig-flow-c': flowColors[2], '--ig-flow-d': flowColors[3] } : undefined,
      },
        h('style', null, SHARED_CSS + CARD_CSS),
        h('div', { className: 'ig-heading' },
          h('strong', null, icon('image', 18), t('cardTitle')),
          h('span', { role: 'status' },
            h('span', { key: tone, className: 'ig-state', 'data-tone': tone },
              badge ? icon(badge, 14) : null, settled ? resultLabel : t('running'))),
          summary.length ? h('div', { className: 'ig-meta' }, summary.map((item) => h('span', { key: item }, item))) : null,
        ),
        running && !showStage ? progress(t('running')) : null,
        failure?.details ? h('div', {
          className: 'ig-pane ig-diagnostic', role: failure.stopped ? 'note' : 'alert', tabIndex: 0,
          style: { whiteSpace: 'pre-wrap', userSelect: 'text', maxHeight: 180, overflowY: 'auto' },
        }, failure.details) : null,
        h('div', { className: `ig-body ${layout}`, style: ratio && ratio < 1 ? { '--ig-column': `${Math.min(260, Math.round(312 * ratio))}px` } : undefined },
          showStage ? h('div', { className: 'ig-frame ig-stage', 'data-wide': ratio > 1, style: frameStyle(ratio) },
            h(LightField, { active: true }), progress(t('running'))) : null,
          layout === 'ig-batch' ? h('div', { className: 'ig-gallery' }, previews) : previews,
          promptView || paramsView ? h('div', { className: 'ig-info' }, promptView, paramsView) : null,
        ),
      );
    }

    const makeToolCardBoundary = (revealImage) => class ToolCardBoundary extends React.Component {
      constructor(props) {
        super(props);
        this.state = { failure: null };
      }

      static getDerivedStateFromProps(props, state) {
        const id = JSON.stringify([props.sessionId, props.callId ?? field(props.block, 'callId'), props.phase, field(props.block, 'seq')]);
        return state.id === id ? null : { id, failure: null };
      }

      static getDerivedStateFromError(error) {
        return { failure: error };
      }

      render() {
        if (this.state.failure) {
          const chinese = String(localeReader()).toLowerCase().startsWith('zh');
          const reason = String(this.state.failure?.message ?? this.state.failure);
          return h(
            'div',
            {
              style: {
                border: `1px solid ${TOKENS.border}`,
                borderRadius: 8,
                padding: 12,
                margin: '6px 0',
                background: TOKENS.surface,
                fontSize: 12,
                color: TOKENS.muted,
              },
            },
            h('div', { style: { fontWeight: 600, color: TOKENS.text, marginBottom: 4 } }, chinese ? ZH.cardTitle : EN.cardTitle),
            `${chinese ? ZH.cardFailed : EN.cardFailed}: ${reason}`,
          );
        }
        return h(ToolCallView, { ...this.props, revealImage });
      }
    };

    return {

      // DSH 0.4 accepts legacy dotted service keys; DSH 0.2/0.3 need them.
      inject: ['slots', 'locale', 'remote', 'remote.settings'],
      apply(ctx) {
        const localeService = ctx.locale;
        localeReader = () => activeLocale(localeService);
        localeStore.source = localeService;
        ctx.effect(() => {
          const syncAppearance = (event) => {
            try {
              if (event.storageArea !== globalThis.localStorage) return;
            } catch { return; }
            for (const store of [themeStore, flowPaletteStore]) {
              if (event.key === store.key || event.key === null) store.sync();
            }
          };
          window.addEventListener?.('storage', syncAppearance);
          return () => window.removeEventListener?.('storage', syncAppearance);
        }, 'image-generation: follow appearance across tabs');
        ctx.effect(
          () => localeService.register(LOCALE_NS, { zh: ZH, en: EN }),
          'image-generation: copy dictionaries',
        );
        ctx.effect(
          () =>
            localeService.subscribe(() => {
              for (const listener of [...localeStore.listeners]) listener();
            }),
          'image-generation: follow the locale',
        );

        const resolveApi = () => {
          try {
            return ctx.remote?.settings ?? ctx.get('remote.settings');
          } catch {
            return undefined;
          }
        };

        // Ask only on a user gesture. A headless or older host must not block sidebar preview.
        const revealImage = async (path, signal) => {
          if (/^[/\\]{2}/u.test(path)) return 'folderUnavailable';
          const desktop = ctx.get('remote.desktopFiles');
          const available = await desktop?.canOpen?.();
          if (!available?.ok || !available.value || signal.aborted) return 'folderUnavailable';
          const result = await desktop.open({ path, action: 'reveal' }, signal);
          return result?.ok && result.value?.opened ? null : 'folderFailed';
        };

        ctx.slots.inject('settings.section', () =>
          ctx.slots.register(
            { name: 'settings.section', id: SECTION_ID, order: 13, label: () => t('section') },
            makeSettingsSection(resolveApi, localeService),
          ),
        );

        ctx.slots.inject('tool.call.toolview', () =>
          ctx.slots.register(
            {
              name: 'tool.call.toolview',
              key: 'generate_image',

              inject: makeToolCardFace,
            },
            makeToolCardBoundary(revealImage),
          ),
        );
      },
    };
  },
});
