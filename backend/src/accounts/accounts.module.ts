import { Global, Module } from '@nestjs/common';
import { AccountsDirectory } from './accounts-directory.service';

@Global()
@Module({ providers: [AccountsDirectory], exports: [AccountsDirectory] })
export class AccountsModule {}
