package com.example.demo;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/** app_mix's users; the table and rows come from the benchmark's init script. */
@Entity
@Table(name = "app_user")
public class AppUser {
    @Id
    private Integer id;

    private String name;

    private String email;

    private String bio;

    public Integer getId() { return id; }
    public String getName() { return name; }
    public String getEmail() { return email; }
    public String getBio() { return bio; }
}
