<template>
  <q-page padding class="row items-center justify-center">
    <q-card class="wb-card text-center q-pa-lg" style="max-width: 480px">
      <q-icon name="construction" size="48px" color="primary" />
      <h2 class="wb-page-title q-mt-md">{{ $route.meta.label }}</h2>
      <p class="wb-muted q-mt-sm q-mb-none">
        Esta área chega na <strong>Etapa {{ $route.meta.stage }}</strong> da construção do Whabixx.
      </p>
    </q-card>
  </q-page>
</template>
