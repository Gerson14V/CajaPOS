<?php

namespace Tests;

use App\Services\BackupService;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;

abstract class TestCase extends BaseTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        // Las pruebas nunca lanzan procesos reales: el hijo usaría la base de .env, no la de prueba
        $this->partialMock(BackupService::class, fn ($mock) => $mock->shouldReceive('lanzarEnSegundoPlano'));
    }
}
