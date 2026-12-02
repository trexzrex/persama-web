import { registrationResponse } from '@/lib/katalis-registration-http';
import { registrationOperation } from '@/lib/katalis-registration-store';
import { studentPool } from '@/lib/katalis-student-store';

export function POST(request: Request) {
  return registrationResponse(request, process.env, (settings, envelope) =>
    registrationOperation(studentPool(settings), settings.key, envelope));
}
