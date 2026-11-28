import { Global, Module } from '@nestjs/common';
import { BiometricCryptoService } from './biometric-crypto.service';

@Global()
@Module({
  providers: [BiometricCryptoService],
  exports: [BiometricCryptoService],
})
export class BiometricCryptoModule {}
