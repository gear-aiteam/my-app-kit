// Vercelサーバーレス関数のエントリポイント。
// ルーティングはvercel.jsonのrewritesで/mcpと/api/*がここに集約される。
import app from '../server.js';

export default app;
