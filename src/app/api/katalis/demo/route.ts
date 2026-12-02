import { postDemo } from '@/lib/katalis-demo';

export async function POST(request: Request) {
  return postDemo(request);
}
