// 输入增强服务。发布的状态只含开关和本次服务的版本标记。
export interface AssistState {
  protocol: 1;
  revision: string;
  context: boolean;
  learning: boolean;
  lexicons: boolean;
}

// code 为空时请求后续联想，left 最多四个汉字，null 表示标点等边界。
export interface AssistQuery {
  revision: string;
  left: string | null;
  code: string;
}

export interface AssistSelection extends AssistQuery {
  word: string;
}

// prefer 只调整已有候选的优先级。extra 是可补入的词条，不能指定输入引擎索引。
export interface AssistReply {
  revision: string;
  prefer: { text: string; pinyin?: string }[];
  extra: { text: string; pinyin: string }[];
  words: string[];
}

export interface AssistCalls {
  query(input: AssistQuery): AssistReply | null;
  confirm(selection: AssistSelection): void;
}

declare module '../vendor/foxpanel/src/shared/public/services.ts' {
  interface RemoteMap {
    'input-assist': { state: AssistState; calls: AssistCalls };
  }
}
