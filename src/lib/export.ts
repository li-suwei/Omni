import type { RedisConnectionConfig } from '@/contexts/ConnectionContext';
import { redisApi } from './ipc';
import { save } from '@tauri-apps/plugin-dialog';
import { writeTextFile } from '@tauri-apps/plugin-fs';

export type ExportFormat = 'json' | 'csv';

interface KeyInfo {
  key: string;
  type: string;
  ttl: number;
}

export async function exportData(
  config: RedisConnectionConfig,
  keyInfo: KeyInfo,
  format: ExportFormat,
): Promise<void> {
  const data = await fetchKeyData(config, keyInfo);
  const content = formatData(keyInfo, data, format);
  const mimeType = format === 'json' ? 'application/json' : 'text/csv';
  const filename = `${keyInfo.key}.${format}`;

  downloadFile(content, filename, mimeType);
}

async function fetchKeyData(config: RedisConnectionConfig, keyInfo: KeyInfo): Promise<unknown> {
  switch (keyInfo.type) {
    case 'string': {
      const res = await redisApi.getString(config.id, keyInfo.key);
      return res.data?.value;
    }
    case 'hash': {
      const res = await redisApi.getHash(config.id, keyInfo.key);
      const record = res.data || {};
      return Object.entries(record).map(([field, value]) => ({ field, value }));
    }
    case 'list': {
      const res = await redisApi.getList(config.id, keyInfo.key, 0, -1);
      const arr = res.data || [];
      return arr.map((value, i) => ({ index: i, value }));
    }
    case 'set': {
      const allMembers: string[] = [];
      let cursor: string = '0';
      do {
        const res = await redisApi.getSet(config.id, keyInfo.key, cursor, 1000);
        const members = res.data?.members || [];
        allMembers.push(...members);
        cursor = res.data?.cursor || '0';
      } while (cursor !== '0');
      return allMembers;
    }
    case 'zset': {
      const allMembers: { member: string; score: number }[] = [];
      let start = 0;
      const pageSize = 1000;
      while (true) {
        const res = await redisApi.getZSet(config.id, keyInfo.key, start, start + pageSize - 1);
        const members = res.data || [];
        allMembers.push(...members);
        if (members.length < pageSize) break;
        start += pageSize;
      }
      return allMembers;
    }
    default:
      throw new Error(`不支持导出类型: ${keyInfo.type}`);
  }
}

function formatData(keyInfo: KeyInfo, data: unknown, format: ExportFormat): string {
  if (format === 'json') {
    return formatJSON(keyInfo, data);
  }
  return formatCSV(keyInfo, data);
}

function formatJSON(keyInfo: KeyInfo, data: unknown): string {
  const exportObj = {
    key: keyInfo.key,
    type: keyInfo.type,
    ttl: keyInfo.ttl,
    exportedAt: new Date().toISOString(),
    data,
  };
  return JSON.stringify(exportObj, null, 2);
}

function formatCSV(keyInfo: KeyInfo, data: unknown): string {
  const rows: string[] = [];

  switch (keyInfo.type) {
    case 'string':
      rows.push('value');
      rows.push(csvEscape(String(data)));
      break;
    case 'hash': {
      const fields = data as { field: string; value: string }[];
      rows.push('field,value');
      for (const f of fields) {
        rows.push(`${csvEscape(f.field)},${csvEscape(f.value)}`);
      }
      break;
    }
    case 'list': {
      const items = data as { index: number; value: string }[];
      rows.push('index,value');
      for (const item of items) {
        rows.push(`${item.index},${csvEscape(item.value)}`);
      }
      break;
    }
    case 'set': {
      const members = data as string[];
      rows.push('member');
      for (const m of members) {
        rows.push(csvEscape(m));
      }
      break;
    }
    case 'zset': {
      const members = data as { member: string; score: number }[];
      rows.push('rank,member,score');
      for (let i = 0; i < members.length; i++) {
        rows.push(`${i},${csvEscape(members[i].member)},${members[i].score}`);
      }
      break;
    }
    default:
      throw new Error(`不支持导出类型: ${keyInfo.type}`);
  }

  // Add UTF-8 BOM for Excel compatibility
  return '\ufeff' + rows.join('\n');
}

function csvEscape(value: string): string {
  if (value.includes(',') || value.includes('"') || value.includes('\n') || value.includes('\r')) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

async function downloadFile(content: string, filename: string, mimeType: string) {
  // Tauri webview 里 <a download> 的 blob 下载不可靠，改用原生保存对话框 + fs 写文件。
  const safeName = filename.replace(/[\\/:*?"<>|]/g, '_');
  const extension = safeName.includes('.') ? safeName.slice(safeName.lastIndexOf('.') + 1) : 'txt';
  const baseName = safeName.includes('.') ? safeName.slice(0, safeName.lastIndexOf('.')) : safeName;
  const filePath = await save({
    defaultPath: `${baseName}.${extension}`,
    filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
  });
  if (!filePath) return; // 用户取消
  await writeTextFile(filePath, content);
}
