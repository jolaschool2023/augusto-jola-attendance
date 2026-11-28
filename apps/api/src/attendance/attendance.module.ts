import { Module } from '@nestjs/common';
import { BiometricModule } from '../biometric/biometric.module';
import { PoliciesModule } from '../policies/policies.module';
import { StationsModule } from '../stations/stations.module';
import { AttendanceController } from './attendance.controller';
import { AttendanceService } from './attendance.service';

@Module({
  imports: [BiometricModule, PoliciesModule, StationsModule],
  controllers: [AttendanceController],
  providers: [AttendanceService],
  exports: [AttendanceService],
})
export class AttendanceModule {}
