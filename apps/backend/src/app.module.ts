import { Module } from '@nestjs/common';
import { CapturesModule } from './captures/captures.module';

@Module({
  imports: [CapturesModule],
})
export class AppModule {}
