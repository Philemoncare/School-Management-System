export interface PutObjectInput {
  bucket: string;
  key: string;
  body: Buffer;
  contentType: string;
  cacheControl?: string;
}

export interface ObjectHead {
  contentLength: number;
  contentType?: string;
  etag?: string;
  lastModified?: Date;
}

export interface PresignPutInput {
  bucket: string;
  key: string;
  contentType: string;
  expiresInSeconds: number;
}

export interface PresignGetInput {
  bucket: string;
  key: string;
  expiresInSeconds: number;
  responseContentDisposition?: string;
  responseContentType?: string;
  responseCacheControl?: string;
}

export interface StorageProvider {
  readonly name: string;
  putObject(input: PutObjectInput): Promise<void>;
  getObject(bucket: string, key: string): Promise<Buffer>;
  headObject(bucket: string, key: string): Promise<ObjectHead | null>;
  deleteObject(bucket: string, key: string): Promise<void>;
  presignPut(input: PresignPutInput): Promise<{ url: string; headers: Record<string, string>; expiresAt: Date }>;
  presignGet(input: PresignGetInput): Promise<{ url: string; expiresAt: Date | null }>;
}
