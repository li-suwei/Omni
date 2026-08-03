export type Language =
  | 'zh-CN'
  | 'zh-TW'
  | 'en-US'
  | 'ja-JP';

export type Theme = 'dark' | 'light' | 'auto' | 'midnight';
export type FontSize = 'small' | 'medium' | 'large';

export interface Translation {
  // 通用
  appName: string;
  settings: string;
  close: string;
  save: string;
  cancel: string;
  confirm: string;
  delete: string;
  edit: string;
  add: string;
  search: string;
  loading: string;
  success: string;
  error: string;
  copy: string;
  copied: string;
  export: string;

  // 工具导航
  toolbox: string;
  toolRedis: string;
  toolRedisDesc: string;
  toolJson: string;
  toolJsonDesc: string;
  toolEncode: string;
  toolEncodeDesc: string;
  toolRegex: string;
  toolStream: string;
  toolStreamDesc: string;
  toolMqtt: string;
  toolMqttDesc: string;
  toolKafka: string;
  toolKafkaDesc: string;
  toolRegexDesc: string;

  // 设置面板 - 分组
  settingsTitle: string;
  settingsGeneral: string;
  settingsGeneralDesc: string;
  settingsAppearance: string;
  settingsAppearanceDesc: string;
  settingsData: string;
  settingsDataDesc: string;
  settingsAbout: string;
  settingsAboutDesc: string;
  settingsReset: string;
  settingsResetDesc: string;
  version: string;
  buildDate: string;
  settingsNavGeneral: string;
  settingsNavAppearance: string;
  settingsNavData: string;
  settingsNavAbout: string;

  // 设置 - 语言
  settingsLanguage: string;
  settingsLanguageDesc: string;
  languageZhCN: string;
  languageZhTW: string;
  languageEnUS: string;
  languageJaJP: string;

  // 设置 - 外观
  settingsTheme: string;
  settingsThemeDesc: string;
  themeDark: string;
  themeLight: string;
  themeAuto: string;
  settingsFontSize: string;
  settingsFontSizeDesc: string;
  fontSizeSmall: string;
  fontSizeMedium: string;
  fontSizeLarge: string;
  settingsDensity: string;
  settingsDensityDesc: string;
  densityCompact: string;
  densityComfortable: string;

  // 设置 - 数据
  settingsAutoSave: string;
  settingsAutoSaveDesc: string;
  settingsDateFormat: string;
  settingsDateFormatDesc: string;
  dateFormatRelative: string;
  dateFormatAbsolute: string;
  settingsPageSize: string;
  settingsPageSizeDesc: string;

  // 设置 - 关于
  aboutDescription: string;
  aboutFeatures: string;
  aboutFeedback: string;

  // 设置 - 通用（自动检测语言）
  settingsAutoDetectLanguage: string;
  settingsAutoDetectLanguageDesc: string;

  // 设置 - 数据（导入/导出配置）
  settingsExportConfig: string;
  settingsExportConfigDesc: string;
  settingsExportFile: string;
  settingsImportConfig: string;
  settingsImportConfigDesc: string;
  settingsImportFile: string;
  settingsExportSuccess: string;
  settingsImportSuccess: string;
  settingsImportFail: string;
  settingsImportConfirmTitle: string;
  settingsImportConfirmDesc: string;
  settingsImportConfirmOk: string;

  // 设置 - 关于（更新/反馈/文档）
  settingsUpdateChannel: string;
  settingsUpToDate: string;
  settingsUpdateAvailable: string;
  settingsCheckUpdate: string;
  settingsAutoCheckUpdate: string;
  settingsAutoCheckUpdateDesc: string;
  settingsFeedback: string;
  settingsDocs: string;
  settingsAboutTagline: string;
  settingsCopyright: string;
  settingsComingSoon: string;
  settingsCheckUpdateFail: string;
  settingsNewVersionAvailable: string;
  settingsUpdateNotes: string;
  settingsDownloadInstall: string;
  settingsDownloading: string;
  settingsRestarting: string;

  // 主题元信息
  themeMidnight: string;
  themeLightMeta: string;
  themeDarkMeta: string;
  themeMidnightMeta: string;
  themeAutoMeta: string;

  // Redis 工具
  redisConnections: string;
  redisAddConnection: string;
  redisEditConnection: string;
  redisDeleteConnection: string;
  redisDeleteConfirm: string;
  redisTestConnection: string;
  redisConnectSuccess: string;
  redisConnectFail: string;
  redisNoConnection: string;
  redisNoConnectionDesc: string;

  // 连接配置
  connName: string;
  connHost: string;
  connPort: string;
  connPassword: string;
  connUsername: string;
  connDatabase: string;
  connTls: string;

  // Redis 标签页
  tabOverview: string;
  tabData: string;
  tabCommand: string;

  // 仪表盘
  dashboardServerInfo: string;
  dashboardVersion: string;
  dashboardUptime: string;
  dashboardOs: string;
  dashboardMemory: string;
  dashboardMemoryUsed: string;
  dashboardMemoryPeak: string;
  dashboardMemoryFrag: string;
  dashboardStats: string;
  dashboardQps: string;
  dashboardHitRate: string;
  dashboardTotalCmds: string;
  dashboardPersistence: string;
  dashboardRdb: string;
  dashboardAof: string;
  dashboardEnabled: string;
  dashboardDisabled: string;
  dashboardConnected: string;
  dashboardClients: string;

  // 数据操作
  dataKeys: string;
  dataType: string;
  dataTtl: string;
  dataActions: string;
  dataAddKey: string;
  dataDeleteSelected: string;
  dataSearch: string;
  dataNoKeys: string;
  dataLoadMore: string;
  dataRefresh: string;
  dataTreeView: string;
  dataListView: string;

  // 数据类型
  typeString: string;
  typeHash: string;
  typeList: string;
  typeSet: string;
  typeZset: string;
  typeUnknown: string;

  // Key 详情
  detailValue: string;
  detailField: string;
  detailScore: string;
  detailMember: string;
  detailIndex: string;
  detailEditValue: string;
  detailAddField: string;
  detailAddMember: string;
  detailPush: string;
  detailPop: string;
  detailDeleteField: string;
  detailDeleteMember: string;
  detailCopyCommand: string;
  detailCommandCopied: string;

  // 命令终端
  cmdTerminal: string;
  cmdPlaceholder: string;
  cmdRun: string;
  cmdClear: string;
  cmdHistory: string;
  cmdResult: string;
  cmdError: string;
  cmdTime: string;

  // 危险命令提示
  dangerCmdTitle: string;
  dangerCmdDesc: string;
  dangerCmdConfirm: string;
  dangerCmdCancel: string;

  // 导出
  exportJson: string;
  exportCsv: string;
  exportSuccess: string;
}

export const translations: Record<Language, Translation> = {
  'zh-CN': {
    appName: 'Omni',
    settings: '设置',
    close: '关闭',
    save: '保存',
    cancel: '取消',
    confirm: '确认',
    delete: '删除',
    edit: '编辑',
    add: '添加',
    search: '搜索',
    loading: '加载中...',
    success: '成功',
    error: '错误',
    copy: '复制',
    copied: '已复制',
    export: '导出',

    toolbox: '工具箱',
    toolRedis: 'Redis 管理',
    toolRedisDesc: 'Redis 数据库可视化管理工具',
    toolStream: '流媒体播放',
    toolStreamDesc: '流媒体播放，支持HLS/FLV/RTMP多种协议',
    toolMqtt: 'MQTT 管理',
    toolMqttDesc: 'MQTT 客户端连接与消息调试工具',
    toolKafka: 'Kafka 管理',
    toolKafkaDesc: 'Kafka 消息队列管理与消息查询工具',
    toolJson: 'JSON 工具',
    toolJsonDesc: 'JSON 格式化、校验、转换',
    toolEncode: '编码转换',
    toolEncodeDesc: 'Base64、URL、HTML 编解码',
    toolRegex: '正则测试',
    toolRegexDesc: '正则表达式在线测试',

    settingsTitle: '设置',
    settingsGeneral: '通用设置',
    settingsGeneralDesc: '语言、地区等基础配置',
    settingsAppearance: '外观设置',
    settingsAppearanceDesc: '主题、字体大小、界面密度',
    settingsData: '数据设置',
    settingsDataDesc: '数据展示格式与分页',
    settingsAbout: '关于',
    settingsAboutDesc: '版本信息与反馈',
    settingsReset: '重置默认设置',
    settingsResetDesc: '重置所有设置为默认值',
    version: '版本',
    buildDate: '构建日期',
    settingsNavGeneral: '通用',
    settingsNavAppearance: '外观',
    settingsNavData: '数据',
    settingsNavAbout: '关于',

    settingsLanguage: '界面语言',
    settingsLanguageDesc: '选择您习惯使用的语言',
    languageZhCN: '简体中文',
    languageZhTW: '繁體中文',
    languageEnUS: 'English',
    languageJaJP: '日本語',

    settingsTheme: '主题模式',
    settingsThemeDesc: '选择界面显示主题',
    themeDark: '深色',
    themeLight: '浅色',
    themeAuto: '跟随系统',
    settingsFontSize: '字体大小',
    settingsFontSizeDesc: '调整界面文字大小',
    fontSizeSmall: '小',
    fontSizeMedium: '中',
    fontSizeLarge: '大',
    settingsDensity: '界面密度',
    settingsDensityDesc: '调整元素间距',
    densityCompact: '紧凑',
    densityComfortable: '舒适',

    settingsAutoSave: '自动保存',
    settingsAutoSaveDesc: '自动保存工作进度到本地',
    settingsDateFormat: '时间格式',
    settingsDateFormatDesc: '选择时间显示方式',
    dateFormatRelative: '相对时间',
    dateFormatAbsolute: '绝对时间',
    settingsPageSize: '每页条数',
    settingsPageSizeDesc: '数据列表每页显示的数量',

    aboutDescription: 'Omni - 面向开发者的多协议数据管理工具，集成 Redis、MQTT、Kafka 等中间件管理能力。',
    aboutFeatures: '包含工具',
    aboutFeedback: '问题反馈',

    settingsAutoDetectLanguage: '启动时自动检测系统语言',
    settingsAutoDetectLanguageDesc: '首次使用时根据浏览器/系统语言自动选择',

    settingsExportConfig: '导出配置',
    settingsExportConfigDesc: '导出全部设置、连接、分组与历史为 JSON 文件，可用于备份或迁移到其他设备。文件含连接密码等敏感信息，请妥善保管。',
    settingsExportFile: '导出为文件…',
    settingsImportConfig: '导入配置',
    settingsImportConfigDesc: '从 JSON 文件恢复数据，将覆盖当前所有设置、连接与历史，此操作不可撤销。',
    settingsImportFile: '选择文件导入…',
    settingsExportSuccess: '配置已导出',
    settingsImportSuccess: '配置已导入',
    settingsImportFail: '导入失败：文件格式无效',
    settingsImportConfirmTitle: '确认导入',
    settingsImportConfirmDesc: '将覆盖当前所有设置、连接与历史数据，确定继续吗？',
    settingsImportConfirmOk: '覆盖并导入',

    settingsUpdateChannel: '更新通道',
    settingsUpToDate: '已是最新',
    settingsUpdateAvailable: '有新版本',
    settingsCheckUpdate: '检查更新',
    settingsAutoCheckUpdate: '自动检查更新',
    settingsAutoCheckUpdateDesc: '启动时检查新版本，发现后在右下角提示',
    settingsFeedback: '反馈建议',
    settingsDocs: '使用文档',
    settingsAboutTagline: '面向开发者的多协议调试与数据工具集',
    settingsCopyright: '© 2026 Omni DevTools · All rights reserved',
    settingsComingSoon: '功能即将上线',
    settingsCheckUpdateFail: '检测更新失败，请检查网络后重试',
    settingsNewVersionAvailable: '发现新版本 v{version}',
    settingsUpdateNotes: '更新说明',
    settingsDownloadInstall: '下载并安装',
    settingsDownloading: '下载中…{pct}%',
    settingsRestarting: '安装完成，即将重启',

    themeMidnight: '深海',
    themeLightMeta: '明亮 · 日间',
    themeDarkMeta: '默认 · 夜间',
    themeMidnightMeta: '青蓝 · 高对比',
    themeAutoMeta: '自动切换',

    redisConnections: '连接列表',
    redisAddConnection: '添加连接',
    redisEditConnection: '编辑连接',
    redisDeleteConnection: '删除连接',
    redisDeleteConfirm: '确定要删除这个连接吗？',
    redisTestConnection: '测试连接',
    redisConnectSuccess: '连接成功',
    redisConnectFail: '连接失败',
    redisNoConnection: '暂无连接',
    redisNoConnectionDesc: '添加一个 Redis 连接开始使用',

    connName: '连接名称',
    connHost: '主机地址',
    connPort: '端口',
    connPassword: '密码',
    connUsername: '用户名',
    connDatabase: '数据库',
    connTls: '启用 TLS',

    tabOverview: '概览',
    tabData: '数据操作',
    tabCommand: '命令终端',

    dashboardServerInfo: '服务器信息',
    dashboardVersion: 'Redis 版本',
    dashboardUptime: '运行时间',
    dashboardOs: '操作系统',
    dashboardMemory: '内存',
    dashboardMemoryUsed: '已用内存',
    dashboardMemoryPeak: '峰值内存',
    dashboardMemoryFrag: '碎片率',
    dashboardStats: '性能统计',
    dashboardQps: 'QPS',
    dashboardHitRate: '命中率',
    dashboardTotalCmds: '总命令数',
    dashboardPersistence: '持久化',
    dashboardRdb: 'RDB',
    dashboardAof: 'AOF',
    dashboardEnabled: '已启用',
    dashboardDisabled: '已禁用',
    dashboardConnected: '已连接',
    dashboardClients: '连接客户端',

    dataKeys: 'Key 列表',
    dataType: '类型',
    dataTtl: 'TTL',
    dataActions: '操作',
    dataAddKey: '添加 Key',
    dataDeleteSelected: '删除选中',
    dataSearch: '搜索 Key...',
    dataNoKeys: '暂无数据',
    dataLoadMore: '加载更多',
    dataRefresh: '刷新',
    dataTreeView: '树视图',
    dataListView: '列表视图',

    typeString: '字符串',
    typeHash: '哈希',
    typeList: '列表',
    typeSet: '集合',
    typeZset: '有序集合',
    typeUnknown: '未知',

    detailValue: '值',
    detailField: '字段',
    detailScore: '分数',
    detailMember: '成员',
    detailIndex: '索引',
    detailEditValue: '编辑值',
    detailAddField: '添加',
    detailAddMember: '添加成员',
    detailPush: '推入',
    detailPop: '弹出',
    detailDeleteField: '删除字段',
    detailDeleteMember: '删除成员',
    detailCopyCommand: '复制命令',
    detailCommandCopied: '命令已复制到剪贴板',

    cmdTerminal: '命令终端',
    cmdPlaceholder: '输入 Redis 命令，按 Enter 执行',
    cmdRun: '执行',
    cmdClear: '清屏',
    cmdHistory: '历史记录',
    cmdResult: '执行结果',
    cmdError: '命令错误',
    cmdTime: '耗时',

    dangerCmdTitle: '危险操作警告',
    dangerCmdDesc: '此命令可能会导致数据丢失，确定要执行吗？',
    dangerCmdConfirm: '确认执行',
    dangerCmdCancel: '取消',

    exportJson: '导出 JSON',
    exportCsv: '导出 CSV',
    exportSuccess: '导出成功',
  },

  'en-US': {
    appName: 'Omni',
    settings: 'Settings',
    close: 'Close',
    save: 'Save',
    cancel: 'Cancel',
    confirm: 'Confirm',
    delete: 'Delete',
    edit: 'Edit',
    add: 'Add',
    search: 'Search',
    loading: 'Loading...',
    success: 'Success',
    error: 'Error',
    copy: 'Copy',
    copied: 'Copied',
    export: 'Export',

    toolbox: 'Toolbox',
    toolRedis: 'Redis Manager',
    toolRedisDesc: 'Redis database visual management tool',
    toolJson: 'JSON Tools',
    toolJsonDesc: 'JSON format, validate, convert',
    toolEncode: 'Encode/Decode',
    toolEncodeDesc: 'Base64, URL, HTML encode & decode',
    toolRegex: 'Regex Tester',
    toolStream: 'Stream Player',
    toolStreamDesc: 'Stream player supporting HLS/FLV/RTMP protocols',
    toolMqtt: 'MQTT Manager',
    toolMqttDesc: 'MQTT client connection and message debugging tool',
    toolKafka: 'Kafka Manager',
    toolKafkaDesc: 'Kafka message queue management and message query tool',
    toolRegexDesc: 'Online regex expression tester',

    settingsTitle: 'Settings',
    settingsGeneral: 'General',
    settingsGeneralDesc: 'Language and basic preferences',
    settingsAppearance: 'Appearance',
    settingsAppearanceDesc: 'Theme, font size, density',
    settingsData: 'Data',
    settingsDataDesc: 'Data display format and pagination',
    settingsAbout: 'About',
    settingsAboutDesc: 'Version info and feedback',
    settingsReset: 'Reset to defaults',
    settingsResetDesc: 'Reset all settings to default',
    version: 'Version',
    buildDate: 'Build Date',
    settingsNavGeneral: 'General',
    settingsNavAppearance: 'Appearance',
    settingsNavData: 'Data',
    settingsNavAbout: 'About',

    settingsLanguage: 'Language',
    settingsLanguageDesc: 'Choose your preferred language',
    languageZhCN: '简体中文',
    languageZhTW: '繁體中文',
    languageEnUS: 'English',
    languageJaJP: '日本語',

    settingsTheme: 'Theme',
    settingsThemeDesc: 'Choose interface theme',
    themeDark: 'Dark',
    themeLight: 'Light',
    themeAuto: 'System',
    settingsFontSize: 'Font Size',
    settingsFontSizeDesc: 'Adjust text size',
    fontSizeSmall: 'Small',
    fontSizeMedium: 'Medium',
    fontSizeLarge: 'Large',
    settingsDensity: 'Density',
    settingsDensityDesc: 'Adjust element spacing',
    densityCompact: 'Compact',
    densityComfortable: 'Comfortable',

    settingsAutoSave: 'Auto Save',
    settingsAutoSaveDesc: 'Auto save work progress locally',
    settingsDateFormat: 'Date Format',
    settingsDateFormatDesc: 'Choose time display format',
    dateFormatRelative: 'Relative',
    dateFormatAbsolute: 'Absolute',
    settingsPageSize: 'Page Size',
    settingsPageSizeDesc: 'Number of items per page',

    aboutDescription: 'Omni - A multi-protocol data management tool for developers, integrating Redis, MQTT, Kafka and more.',
    aboutFeatures: 'Included Tools',
    aboutFeedback: 'Feedback',

    settingsAutoDetectLanguage: 'Auto-detect system language on launch',
    settingsAutoDetectLanguageDesc: 'On first use, pick based on browser/system language',

    settingsExportConfig: 'Export Settings',
    settingsExportConfigDesc: 'Export all settings, connections, folders and history as a JSON file for backup or migration. The file contains sensitive data like passwords — keep it safe.',
    settingsExportFile: 'Export to file…',
    settingsImportConfig: 'Import Settings',
    settingsImportConfigDesc: 'Restore from a JSON file; this overwrites all current settings, connections and history. Cannot be undone.',
    settingsImportFile: 'Choose file to import…',
    settingsExportSuccess: 'Settings exported',
    settingsImportSuccess: 'Settings imported',
    settingsImportFail: 'Import failed: invalid file format',
    settingsImportConfirmTitle: 'Confirm import',
    settingsImportConfirmDesc: 'This will overwrite all current settings, connections and history. Continue?',
    settingsImportConfirmOk: 'Overwrite and import',

    settingsUpdateChannel: 'Update channel',
    settingsUpToDate: 'Up to date',
    settingsUpdateAvailable: 'Update available',
    settingsCheckUpdate: 'Check for updates',
    settingsAutoCheckUpdate: 'Auto-check updates',
    settingsAutoCheckUpdateDesc: 'Check for new versions on startup and notify at the bottom-right',
    settingsFeedback: 'Feedback',
    settingsDocs: 'Documentation',
    settingsAboutTagline: 'A multi-protocol debugging & data toolkit for developers',
    settingsCopyright: '© 2026 Omni DevTools · All rights reserved',
    settingsComingSoon: 'Coming soon',
    settingsCheckUpdateFail: 'Update check failed. Please check your network and try again',
    settingsNewVersionAvailable: 'New version v{version} available',
    settingsUpdateNotes: 'Release notes',
    settingsDownloadInstall: 'Download and install',
    settingsDownloading: 'Downloading…{pct}%',
    settingsRestarting: 'Installed. Restarting…',

    themeMidnight: 'Midnight',
    themeLightMeta: 'Bright · Day',
    themeDarkMeta: 'Default · Night',
    themeMidnightMeta: 'Cyan · High contrast',
    themeAutoMeta: 'Auto switch',

    redisConnections: 'Connections',
    redisAddConnection: 'Add Connection',
    redisEditConnection: 'Edit Connection',
    redisDeleteConnection: 'Delete Connection',
    redisDeleteConfirm: 'Delete this connection?',
    redisTestConnection: 'Test Connection',
    redisConnectSuccess: 'Connected',
    redisConnectFail: 'Connection Failed',
    redisNoConnection: 'No Connections',
    redisNoConnectionDesc: 'Add a Redis connection to get started',

    connName: 'Connection Name',
    connHost: 'Host',
    connPort: 'Port',
    connPassword: 'Password',
    connUsername: 'Username',
    connDatabase: 'Database',
    connTls: 'Enable TLS',

    tabOverview: 'Overview',
    tabData: 'Data Browser',
    tabCommand: 'Terminal',

    dashboardServerInfo: 'Server Info',
    dashboardVersion: 'Redis Version',
    dashboardUptime: 'Uptime',
    dashboardOs: 'OS',
    dashboardMemory: 'Memory',
    dashboardMemoryUsed: 'Used Memory',
    dashboardMemoryPeak: 'Peak Memory',
    dashboardMemoryFrag: 'Fragmentation',
    dashboardStats: 'Performance',
    dashboardQps: 'QPS',
    dashboardHitRate: 'Hit Rate',
    dashboardTotalCmds: 'Total Commands',
    dashboardPersistence: 'Persistence',
    dashboardRdb: 'RDB',
    dashboardAof: 'AOF',
    dashboardEnabled: 'Enabled',
    dashboardDisabled: 'Disabled',
    dashboardConnected: 'Connected',
    dashboardClients: 'Clients',

    dataKeys: 'Keys',
    dataType: 'Type',
    dataTtl: 'TTL',
    dataActions: 'Actions',
    dataAddKey: 'Add Key',
    dataDeleteSelected: 'Delete Selected',
    dataSearch: 'Search keys...',
    dataNoKeys: 'No data',
    dataLoadMore: 'Load More',
    dataRefresh: 'Refresh',
    dataTreeView: 'Tree View',
    dataListView: 'List View',

    typeString: 'String',
    typeHash: 'Hash',
    typeList: 'List',
    typeSet: 'Set',
    typeZset: 'Sorted Set',
    typeUnknown: 'Unknown',

    detailValue: 'Value',
    detailField: 'Field',
    detailScore: 'Score',
    detailMember: 'Member',
    detailIndex: 'Index',
    detailEditValue: 'Edit Value',
    detailAddField: 'Add Field',
    detailAddMember: 'Add Member',
    detailPush: 'Push',
    detailPop: 'Pop',
    detailDeleteField: 'Delete Field',
    detailDeleteMember: 'Delete Member',
    detailCopyCommand: 'Copy Command',
    detailCommandCopied: 'Command copied to clipboard',

    cmdTerminal: 'Terminal',
    cmdPlaceholder: 'Enter Redis command, press Enter to execute',
    cmdRun: 'Run',
    cmdClear: 'Clear',
    cmdHistory: 'History',
    cmdResult: 'Result',
    cmdError: 'Command Error',
    cmdTime: 'Time',

    dangerCmdTitle: 'Dangerous Operation',
    dangerCmdDesc: 'This command may cause data loss. Are you sure?',
    dangerCmdConfirm: 'Execute',
    dangerCmdCancel: 'Cancel',

    exportJson: 'Export JSON',
    exportCsv: 'Export CSV',
    exportSuccess: 'Export successful',
  },

  'ja-JP': {
    appName: 'Omni',
    settings: '設定',
    close: '閉じる',
    save: '保存',
    cancel: 'キャンセル',
    confirm: '確認',
    delete: '削除',
    edit: '編集',
    add: '追加',
    search: '検索',
    loading: '読み込み中...',
    success: '成功',
    error: 'エラー',
    copy: 'コピー',
    copied: 'コピー済み',
    export: 'エクスポート',

    toolbox: 'ツールボックス',
    toolRedis: 'Redis 管理',
    toolRedisDesc: 'Redis データベース視覚管理ツール',
    toolJson: 'JSON ツール',
    toolJsonDesc: 'JSON フォーマット、検証、変換',
    toolEncode: 'エンコード',
    toolEncodeDesc: 'Base64、URL、HTML エンコード/デコード',
    toolRegex: '正規表現テスト',
    toolStream: 'ストリームプレーヤー',
    toolStreamDesc: 'HLS/FLV/RTMPなどのプロトコルに対応',
    toolMqtt: 'MQTT 管理',
    toolMqttDesc: 'MQTTクライアント接続とメッセージデバッグツール',
    toolKafka: 'Kafka 管理',
    toolKafkaDesc: 'Kafkaメッセージキュー管理とメッセージクエリツール',
    toolRegexDesc: 'オンライン正規表現テスター',

    settingsTitle: '設定',
    settingsGeneral: '一般設定',
    settingsGeneralDesc: '言語と基本設定',
    settingsAppearance: '外観',
    settingsAppearanceDesc: 'テーマ、フォントサイズ',
    settingsData: 'データ',
    settingsDataDesc: 'データ表示形式',
    settingsAbout: 'について',
    settingsAboutDesc: 'バージョン情報とフィードバック',
    settingsReset: 'デフォルトにリセット',
    settingsResetDesc: 'すべての設定をデフォルトにリセット',
    version: 'バージョン',
    buildDate: 'ビルド日',
    settingsNavGeneral: '一般',
    settingsNavAppearance: '外観',
    settingsNavData: 'データ',
    settingsNavAbout: '情報',

    settingsLanguage: '言語',
    settingsLanguageDesc: '表示言語を選択',
    languageZhCN: '簡体中文',
    languageZhTW: '繁體中文',
    languageEnUS: 'English',
    languageJaJP: '日本語',

    settingsTheme: 'テーマ',
    settingsThemeDesc: 'テーマを選択',
    themeDark: 'ダーク',
    themeLight: 'ライト',
    themeAuto: 'システム',
    settingsFontSize: 'フォントサイズ',
    settingsFontSizeDesc: 'テキストサイズ調整',
    fontSizeSmall: '小',
    fontSizeMedium: '中',
    fontSizeLarge: '大',
    settingsDensity: '密度',
    settingsDensityDesc: '要素間隔調整',
    densityCompact: 'コンパクト',
    densityComfortable: '快適',

    settingsAutoSave: '自動保存',
    settingsAutoSaveDesc: '作業進捗を自動保存',
    settingsDateFormat: '日付形式',
    settingsDateFormatDesc: '時間表示形式',
    dateFormatRelative: '相対',
    dateFormatAbsolute: '絶対',
    settingsPageSize: 'ページサイズ',
    settingsPageSizeDesc: '1ページあたりの項目数',

    aboutDescription: 'Omni - 開発者向けマルチプロトコルデータ管理ツール、Redis・MQTT・Kafka などを統合。',
    aboutFeatures: '含まれるツール',
    aboutFeedback: 'フィードバック',

    settingsAutoDetectLanguage: '起動時にシステム言語を自動検出',
    settingsAutoDetectLanguageDesc: '初回使用時にブラウザ/システム言語から自動選択',

    settingsExportConfig: '設定をエクスポート',
    settingsExportConfigDesc: 'すべての設定・接続・グループ・履歴を JSON ファイルにエクスポートし、バックアップや移行に利用します。ファイルには接続パスワード等の機密情報が含まれますので厳重に保管してください。',
    settingsExportFile: 'ファイルにエクスポート…',
    settingsImportConfig: '設定をインポート',
    settingsImportConfigDesc: 'JSON ファイルから復元し、現在のすべての設定・接続・履歴を上書きします。この操作は取り消せません。',
    settingsImportFile: 'ファイルを選択してインポート…',
    settingsExportSuccess: '設定をエクスポートしました',
    settingsImportSuccess: '設定をインポートしました',
    settingsImportFail: 'インポート失敗：ファイル形式が無効です',
    settingsImportConfirmTitle: 'インポートの確認',
    settingsImportConfirmDesc: '現在のすべての設定・接続・履歴データを上書きします。続行しますか？',
    settingsImportConfirmOk: '上書きしてインポート',

    settingsUpdateChannel: '更新チャネル',
    settingsUpToDate: '最新です',
    settingsUpdateAvailable: '新バージョンあり',
    settingsCheckUpdate: '更新を確認',
    settingsAutoCheckUpdate: '自動で更新を確認',
    settingsAutoCheckUpdateDesc: '起動時に新バージョンを確認し、右下に通知します',
    settingsFeedback: 'フィードバック',
    settingsDocs: 'ドキュメント',
    settingsAboutTagline: '開発者向けマルチプロトコル デバッグ & データツール集',
    settingsCopyright: '© 2026 Omni DevTools · All rights reserved',
    settingsComingSoon: '近日公開',
    settingsCheckUpdateFail: '更新の確認に失敗しました。ネットワークを確認して再試行してください',
    settingsNewVersionAvailable: '新バージョン v{version} が利用可能です',
    settingsUpdateNotes: 'リリースノート',
    settingsDownloadInstall: 'ダウンロードしてインストール',
    settingsDownloading: 'ダウンロード中…{pct}%',
    settingsRestarting: 'インストール完了。再起動します…',

    themeMidnight: '深海',
    themeLightMeta: '明るい · 日中',
    themeDarkMeta: 'デフォルト · 夜間',
    themeMidnightMeta: 'シアン · 高コントラスト',
    themeAutoMeta: '自動切替',

    redisConnections: '接続一覧',
    redisAddConnection: '接続追加',
    redisEditConnection: '接続編集',
    redisDeleteConnection: '接続削除',
    redisDeleteConfirm: 'この接続を削除しますか？',
    redisTestConnection: '接続テスト',
    redisConnectSuccess: '接続成功',
    redisConnectFail: '接続失敗',
    redisNoConnection: '接続なし',
    redisNoConnectionDesc: 'Redis接続を追加して始めましょう',

    connName: '接続名',
    connHost: 'ホスト',
    connPort: 'ポート',
    connPassword: 'パスワード',
    connUsername: 'ユーザー名',
    connDatabase: 'データベース',
    connTls: 'TLS 有効',

    tabOverview: '概要',
    tabData: 'データ',
    tabCommand: 'ターミナル',

    dashboardServerInfo: 'サーバー情報',
    dashboardVersion: 'Redis バージョン',
    dashboardUptime: '稼働時間',
    dashboardOs: 'OS',
    dashboardMemory: 'メモリ',
    dashboardMemoryUsed: '使用メモリ',
    dashboardMemoryPeak: 'ピークメモリ',
    dashboardMemoryFrag: '断片化率',
    dashboardStats: 'パフォーマンス',
    dashboardQps: 'QPS',
    dashboardHitRate: 'ヒット率',
    dashboardTotalCmds: '総コマンド数',
    dashboardPersistence: '永続化',
    dashboardRdb: 'RDB',
    dashboardAof: 'AOF',
    dashboardEnabled: '有効',
    dashboardDisabled: '無効',
    dashboardConnected: '接続中',
    dashboardClients: 'クライアント',

    dataKeys: 'キー一覧',
    dataType: 'タイプ',
    dataTtl: 'TTL',
    dataActions: '操作',
    dataAddKey: 'キー追加',
    dataDeleteSelected: '選択削除',
    dataSearch: 'キー検索...',
    dataNoKeys: 'データなし',
    dataLoadMore: 'もっと読み込む',
    dataRefresh: '更新',
    dataTreeView: 'ツリー表示',
    dataListView: 'リスト表示',

    typeString: '文字列',
    typeHash: 'ハッシュ',
    typeList: 'リスト',
    typeSet: 'セット',
    typeZset: 'ソート済みセット',
    typeUnknown: '不明',

    detailValue: '値',
    detailField: 'フィールド',
    detailScore: 'スコア',
    detailMember: 'メンバー',
    detailIndex: 'インデックス',
    detailEditValue: '値編集',
    detailAddField: 'フィールド追加',
    detailAddMember: 'メンバー追加',
    detailPush: 'プッシュ',
    detailPop: 'ポップ',
    detailDeleteField: 'フィールド削除',
    detailDeleteMember: 'メンバー削除',
    detailCopyCommand: 'コマンドコピー',
    detailCommandCopied: 'クリップボードにコピーしました',

    cmdTerminal: 'ターミナル',
    cmdPlaceholder: 'Redisコマンドを入力、Enterで実行',
    cmdRun: '実行',
    cmdClear: 'クリア',
    cmdHistory: '履歴',
    cmdResult: '結果',
    cmdError: 'コマンドエラー',
    cmdTime: '時間',

    dangerCmdTitle: '危険な操作',
    dangerCmdDesc: 'データが失われる可能性があります。実行しますか？',
    dangerCmdConfirm: '実行',
    dangerCmdCancel: 'キャンセル',

    exportJson: 'JSON エクスポート',
    exportCsv: 'CSV エクスポート',
    exportSuccess: 'エクスポート成功',
  },

  'zh-TW': {
    appName: 'Omni',
    settings: '設定',
    close: '關閉',
    save: '儲存',
    cancel: '取消',
    confirm: '確認',
    delete: '刪除',
    edit: '編輯',
    add: '新增',
    search: '搜尋',
    loading: '載入中...',
    success: '成功',
    error: '錯誤',
    copy: '複製',
    copied: '已複製',
    export: '匯出',

    toolbox: '工具箱',
    toolRedis: 'Redis 管理',
    toolRedisDesc: 'Redis 資料庫視覺化管理工具',
    toolJson: 'JSON 工具',
    toolJsonDesc: 'JSON 格式化、校驗、轉換',
    toolEncode: '編碼轉換',
    toolEncodeDesc: 'Base64、URL、HTML 編解碼',
    toolRegex: '正則測試',
    toolStream: '串流媒體播放',
    toolStreamDesc: '串流媒體播放，支援 HLS/FLV/RTMP 多種協議',
    toolMqtt: 'MQTT 管理',
    toolMqttDesc: 'MQTT 客戶端連線與訊息除錯工具',
    toolKafka: 'Kafka 管理',
    toolKafkaDesc: 'Kafka 訊息佇列管理與訊息查詢工具',
    toolRegexDesc: '正規表示式線上測試',

    settingsTitle: '設定',
    settingsGeneral: '一般設定',
    settingsGeneralDesc: '語言、地區等基礎配置',
    settingsAppearance: '外觀設定',
    settingsAppearanceDesc: '主題、字型大小、介面密度',
    settingsData: '資料設定',
    settingsDataDesc: '資料展示格式與分頁',
    settingsAbout: '關於',
    settingsAboutDesc: '版本資訊與回饋',
    settingsReset: '重設預設設定',
    settingsResetDesc: '重設所有設定為預設值',
    version: '版本',
    buildDate: '建置日期',
    settingsNavGeneral: '一般',
    settingsNavAppearance: '外觀',
    settingsNavData: '資料',
    settingsNavAbout: '關於',

    settingsLanguage: '介面語言',
    settingsLanguageDesc: '選擇您習慣使用的語言',
    languageZhCN: '简体中文',
    languageZhTW: '繁體中文',
    languageEnUS: 'English',
    languageJaJP: '日本語',

    settingsTheme: '主題模式',
    settingsThemeDesc: '選擇介面顯示主題',
    themeDark: '深色',
    themeLight: '淺色',
    themeAuto: '跟隨系統',
    settingsFontSize: '字型大小',
    settingsFontSizeDesc: '調整介面文字大小',
    fontSizeSmall: '小',
    fontSizeMedium: '中',
    fontSizeLarge: '大',
    settingsDensity: '介面密度',
    settingsDensityDesc: '調整元素間距',
    densityCompact: '緊湊',
    densityComfortable: '舒適',

    settingsAutoSave: '自動儲存',
    settingsAutoSaveDesc: '自動儲存工作進度到本地',
    settingsDateFormat: '時間格式',
    settingsDateFormatDesc: '選擇時間顯示方式',
    dateFormatRelative: '相對時間',
    dateFormatAbsolute: '絕對時間',
    settingsPageSize: '每頁筆數',
    settingsPageSizeDesc: '資料列表每頁顯示的數量',

    aboutDescription: 'Omni - 面向開發者的多協議資料管理工具，整合 Redis、MQTT、Kafka 等中介軟體管理能力。',
    aboutFeatures: '包含工具',
    aboutFeedback: '問題回饋',

    settingsAutoDetectLanguage: '啟動時自動偵測系統語言',
    settingsAutoDetectLanguageDesc: '首次使用時根據瀏覽器/系統語言自動選擇',

    settingsExportConfig: '匯出設定',
    settingsExportConfigDesc: '將全部設定、連線、分組與歷史匯出為 JSON 檔案，可用於備份或遷移到其他裝置。檔案含連線密碼等敏感資訊，請妥善保管。',
    settingsExportFile: '匯出為檔案…',
    settingsImportConfig: '匯入設定',
    settingsImportConfigDesc: '從 JSON 檔案還原資料，將覆蓋目前所有設定、連線與歷史，此操作不可撤銷。',
    settingsImportFile: '選擇檔案匯入…',
    settingsExportSuccess: '設定已匯出',
    settingsImportSuccess: '設定已匯入',
    settingsImportFail: '匯入失敗：檔案格式無效',
    settingsImportConfirmTitle: '確認匯入',
    settingsImportConfirmDesc: '將覆蓋目前所有設定、連線與歷史資料，確定繼續嗎？',
    settingsImportConfirmOk: '覆蓋並匯入',

    settingsUpdateChannel: '更新通道',
    settingsUpToDate: '已是最新',
    settingsUpdateAvailable: '有新版本',
    settingsCheckUpdate: '檢查更新',
    settingsAutoCheckUpdate: '自動檢查更新',
    settingsAutoCheckUpdateDesc: '啟動時檢查新版本，發現後在右下角提示',
    settingsFeedback: '回饋建議',
    settingsDocs: '使用文件',
    settingsAboutTagline: '面向開發者的多協議除錯與資料工具集',
    settingsCopyright: '© 2026 Omni DevTools · All rights reserved',
    settingsComingSoon: '功能即將上線',
    settingsCheckUpdateFail: '檢測更新失敗，請檢查網路後重試',
    settingsNewVersionAvailable: '發現新版本 v{version}',
    settingsUpdateNotes: '更新說明',
    settingsDownloadInstall: '下載並安裝',
    settingsDownloading: '下載中…{pct}%',
    settingsRestarting: '安裝完成，即將重啟',

    themeMidnight: '深海',
    themeLightMeta: '明亮 · 日間',
    themeDarkMeta: '預設 · 夜間',
    themeMidnightMeta: '青藍 · 高對比',
    themeAutoMeta: '自動切換',

    redisConnections: '連線列表',
    redisAddConnection: '新增連線',
    redisEditConnection: '編輯連線',
    redisDeleteConnection: '刪除連線',
    redisDeleteConfirm: '確定要刪除這個連線嗎？',
    redisTestConnection: '測試連線',
    redisConnectSuccess: '連線成功',
    redisConnectFail: '連線失敗',
    redisNoConnection: '暫無連線',
    redisNoConnectionDesc: '新增一個 Redis 連線開始使用',

    connName: '連線名稱',
    connHost: '主機位址',
    connPort: '連接埠',
    connPassword: '密碼',
    connUsername: '使用者名稱',
    connDatabase: '資料庫',
    connTls: '啟用 TLS',

    tabOverview: '概覽',
    tabData: '資料操作',
    tabCommand: '命令終端',

    dashboardServerInfo: '伺服器資訊',
    dashboardVersion: 'Redis 版本',
    dashboardUptime: '執行時間',
    dashboardOs: '作業系統',
    dashboardMemory: '記憶體',
    dashboardMemoryUsed: '已用記憶體',
    dashboardMemoryPeak: '峰值記憶體',
    dashboardMemoryFrag: '碎片率',
    dashboardStats: '效能統計',
    dashboardQps: 'QPS',
    dashboardHitRate: '命中率',
    dashboardTotalCmds: '總命令數',
    dashboardPersistence: '持久化',
    dashboardRdb: 'RDB',
    dashboardAof: 'AOF',
    dashboardEnabled: '已啟用',
    dashboardDisabled: '已停用',
    dashboardConnected: '已連線',
    dashboardClients: '連線客戶端',

    dataKeys: 'Key 列表',
    dataType: '類型',
    dataTtl: 'TTL',
    dataActions: '操作',
    dataAddKey: '新增 Key',
    dataDeleteSelected: '刪除所選',
    dataSearch: '搜尋 Key...',
    dataNoKeys: '暫無資料',
    dataLoadMore: '載入更多',
    dataRefresh: '重新整理',
    dataTreeView: '樹狀檢視',
    dataListView: '列表檢視',

    typeString: '字串',
    typeHash: '雜湊',
    typeList: '列表',
    typeSet: '集合',
    typeZset: '有序集合',
    typeUnknown: '未知',

    detailValue: '值',
    detailField: '欄位',
    detailScore: '分數',
    detailMember: '成員',
    detailIndex: '索引',
    detailEditValue: '編輯值',
    detailAddField: '新增欄位',
    detailAddMember: '新增成員',
    detailPush: '推入',
    detailPop: '彈出',
    detailDeleteField: '刪除欄位',
    detailDeleteMember: '刪除成員',
    detailCopyCommand: '複製命令',
    detailCommandCopied: '命令已複製到剪貼簿',

    cmdTerminal: '命令終端',
    cmdPlaceholder: '輸入 Redis 命令，按 Enter 執行',
    cmdRun: '執行',
    cmdClear: '清屏',
    cmdHistory: '歷史記錄',
    cmdResult: '執行結果',
    cmdError: '命令錯誤',
    cmdTime: '耗時',

    dangerCmdTitle: '危險操作警告',
    dangerCmdDesc: '此命令可能會導致資料遺失，確定要執行嗎？',
    dangerCmdConfirm: '確認執行',
    dangerCmdCancel: '取消',

    exportJson: '匯出 JSON',
    exportCsv: '匯出 CSV',
    exportSuccess: '匯出成功',
  },
};
