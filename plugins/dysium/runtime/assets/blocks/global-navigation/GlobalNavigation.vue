<script setup>
import {
  SystemButton,
  SystemDrawer,
  SystemDrawerClose,
  SystemDrawerContent,
  SystemDrawerDescription,
  SystemDrawerHeader,
  SystemDrawerTitle,
  SystemDrawerTrigger,
  SystemLink,
  SystemLogo,
  SystemNavigationMenu,
  SystemNavigationMenuContent,
  SystemNavigationMenuItem,
  SystemNavigationMenuLink,
  SystemNavigationMenuList,
  SystemNavigationMenuTrigger,
} from "@/desyium/components.generated.js"

defineProps({
  brandName: { type: String, required: true },
  brandHref: { type: String, default: "/" },
  logoSrc: { type: String, default: "" },
  destinations: { type: Array, required: true },
  actionLabel: { type: String, default: "" },
  actionHref: { type: String, default: "" },
  navigationLabel: { type: String, default: "Primary navigation" },
  mobileLabel: { type: String, default: "Menu" },
})

defineEmits(["action"])
</script>

<template>
  <header data-block="global-navigation" class="desyium-block desyium-global-navigation">
    <div class="desyium-global-navigation__identity">
      <SystemLogo :name="brandName" :href="brandHref" :src="logoSrc" />
    </div>

    <SystemNavigationMenu class="desyium-global-navigation__desktop" :aria-label="navigationLabel">
      <SystemNavigationMenuList>
        <SystemNavigationMenuItem v-for="destination in (destinations ?? []).slice(0, 8)" data-desyium-max="8" :key="destination.href ?? destination.label">
          <template v-if="destination.children?.length">
            <SystemNavigationMenuTrigger>{{ destination.label }}</SystemNavigationMenuTrigger>
            <SystemNavigationMenuContent>
              <ul class="desyium-global-navigation__submenu" role="list">
                <li v-for="child in (destination.children ?? []).slice(0, 8)" data-desyium-max="8" :key="child.href">
                  <SystemNavigationMenuLink :href="child.href" :active="child.current ?? false">
                    <strong>{{ child.label }}</strong>
                    <span v-if="child.description">{{ child.description }}</span>
                  </SystemNavigationMenuLink>
                </li>
              </ul>
            </SystemNavigationMenuContent>
          </template>
          <SystemNavigationMenuLink
            v-else
            :href="destination.href"
            :active="destination.current ?? false"
            :aria-current="destination.current ? 'page' : undefined"
          >
            {{ destination.label }}
          </SystemNavigationMenuLink>
        </SystemNavigationMenuItem>
      </SystemNavigationMenuList>
    </SystemNavigationMenu>

    <div v-if="actionLabel" class="desyium-global-navigation__action">
      <SystemButton v-if="actionHref" as-child treatment="primary">
        <SystemLink :href="actionHref">{{ actionLabel }}</SystemLink>
      </SystemButton>
      <SystemButton v-else treatment="primary" @click="$emit('action')">{{ actionLabel }}</SystemButton>
    </div>

    <SystemDrawer>
      <SystemDrawerTrigger as-child>
        <SystemButton class="desyium-global-navigation__mobile-trigger" treatment="quiet" type="button">
          {{ mobileLabel }}
        </SystemButton>
      </SystemDrawerTrigger>
      <SystemDrawerContent class="desyium-global-navigation__drawer">
        <SystemDrawerHeader>
          <SystemDrawerTitle>{{ navigationLabel }}</SystemDrawerTitle>
          <SystemDrawerDescription class="desyium-block__visually-hidden">
            Choose a destination or continue to the primary action.
          </SystemDrawerDescription>
        </SystemDrawerHeader>
        <nav :aria-label="navigationLabel">
          <ul class="desyium-global-navigation__mobile-list" role="list">
            <li v-for="destination in (destinations ?? []).slice(0, 8)" data-desyium-max="8" :key="destination.href ?? destination.label">
              <p v-if="destination.children?.length" class="desyium-global-navigation__mobile-group">{{ destination.label }}</p>
              <SystemDrawerClose v-else as-child>
                <SystemLink :href="destination.href" :aria-current="destination.current ? 'page' : undefined">
                  {{ destination.label }}
                </SystemLink>
              </SystemDrawerClose>
              <ul v-if="destination.children?.length" role="list">
                <li v-for="child in (destination.children ?? []).slice(0, 8)" data-desyium-max="8" :key="child.href">
                  <SystemDrawerClose as-child>
                    <SystemLink :href="child.href" :aria-current="child.current ? 'page' : undefined">
                      <span>{{ child.label }}</span>
                      <small v-if="child.description">{{ child.description }}</small>
                    </SystemLink>
                  </SystemDrawerClose>
                </li>
              </ul>
            </li>
          </ul>
        </nav>
        <div v-if="actionLabel" class="desyium-global-navigation__mobile-action">
          <SystemDrawerClose v-if="actionHref" as-child>
            <SystemLink :href="actionHref">{{ actionLabel }}</SystemLink>
          </SystemDrawerClose>
          <SystemDrawerClose v-else as-child>
            <SystemButton treatment="primary" @click="$emit('action')">{{ actionLabel }}</SystemButton>
          </SystemDrawerClose>
        </div>
      </SystemDrawerContent>
    </SystemDrawer>
  </header>
</template>
