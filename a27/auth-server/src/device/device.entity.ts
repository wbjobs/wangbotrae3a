import { Entity, Column, PrimaryGeneratedColumn, CreateDateColumn, UpdateDateColumn } from 'typeorm';

@Entity()
export class Device {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  fingerprint: string;

  @Column()
  deviceName: string;

  @Column()
  os: string;

  @Column({ default: true })
  isActive: boolean;

  @Column({ type: 'datetime', nullable: true })
  lastOnlineAt: Date;

  @Column({ type: 'bigint', nullable: true })
  lastServerTime: number;

  @Column({ type: 'integer', default: 72 })
  offlineGracePeriodHours: number;

  @Column({ type: 'text', nullable: true })
  offlineToken: string;

  @Column({ nullable: true })
  phoneNumber: string;

  @Column({ default: false })
  isVerified: boolean;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
