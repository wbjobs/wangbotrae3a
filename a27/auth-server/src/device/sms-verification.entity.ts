import { Entity, Column, PrimaryGeneratedColumn, CreateDateColumn } from 'typeorm';

@Entity()
export class SmsVerification {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  phoneNumber: string;

  @Column({ length: 6 })
  code: string;

  @Column({ default: false })
  isUsed: boolean;

  @Column({ type: 'datetime' })
  expiresAt: Date;

  @Column({ default: 0 })
  attemptCount: number;

  @Column({ nullable: true })
  targetDeviceFingerprint: string;

  @Column({ nullable: true })
  oldDeviceFingerprint: string;

  @Column({ default: false })
  isMigrationRequest: boolean;

  @CreateDateColumn()
  createdAt: Date;
}
